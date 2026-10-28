#!/usr/bin/env python3
"""Exercise live SSO, upload, moderation and revocation with an isolated temporary account."""
import base64
import hashlib
import json
import secrets
import subprocess
import sys
import urllib.error
import urllib.request
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import urlsplit

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None

def request(url, method='GET', body=None, headers=None):
    actual_headers = {'Cache-Control': 'no-cache', 'User-Agent': 'niuren-community-release/1.0', **(headers or {})}
    if isinstance(body, dict):
        body = json.dumps(body).encode()
        actual_headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=body, headers=actual_headers, method=method)
    try:
        result = urllib.request.build_opener(NoRedirect()).open(req, timeout=25)
    except urllib.error.HTTPError as error:
        result = error
    return result.status, result.headers, result.read()

def cookie(headers, name):
    for header in headers.get_all('Set-Cookie', []):
        values = SimpleCookie()
        values.load(header)
        if name in values:
            return name + '=' + values[name].value
    raise RuntimeError('Expected login cookie missing')

def main():
    root, origin = Path(sys.argv[1]), sys.argv[2].rstrip('/')
    settings = {}
    for line in (root / 'deploy/community/.env.local').read_text().splitlines():
        if '=' in line:
            k, v = line.split('=', 1)
            settings[k] = v.strip()
    community = ['docker', 'compose', '--env-file', str(root / 'deploy/community/.env.local'), '-f', str(root / 'deploy/community/compose.production.yaml')]
    master = ['docker', 'compose', '-f', str(root / 'compose.yaml')]
    def run(args, script=None):
        result = subprocess.run(args, input=script, text=True, capture_output=True, cwd=root, timeout=40)
        if result.returncode:
            raise RuntimeError('Temporary fixture operation failed')
        return result.stdout
    pg_prefix = '''import pg from 'pg'; import {randomBytes,createHash,createHmac} from 'node:crypto';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_SSL==='true'?{rejectUnauthorized:false}:false});
'''
    fixture = None
    media_key = None
    stage = 'fixture creation'
    try:
        code = pg_prefix + '''
const userId=randomBytes(32).toString('hex'), sessionId=randomBytes(32).toString('hex'), token=randomBytes(32).toString('hex');
const hash=createHash('sha256').update('account:'+userId).digest('hex');
try {
 await pool.query('BEGIN');
 await pool.query('INSERT INTO auth_identity_ids(id) VALUES($1)',[userId]);
 await pool.query('INSERT INTO auth_users(id,name,email,"emailVerified","interactionHash") VALUES($1,$2,$3,true,$4)',[userId,'社区接入验收','community-smoke-'+userId+'@example.invalid',hash]);
 await pool.query(`INSERT INTO auth_sessions(id,"userId",token,"expiresAt","userAgent") VALUES($1,$2,$3,NOW()+INTERVAL '10 minutes',$4)`,[sessionId,userId,token,'community release verification']);
 await pool.query('COMMIT');
 const signature=createHmac('sha256',process.env.BETTER_AUTH_SECRET).update(token).digest('base64');
 console.log(JSON.stringify({userId,sessionId,hash,cookie:'__Secure-niuren_auth.session_token='+encodeURIComponent(token+'.'+signature)}));
} catch(error) {await pool.query('ROLLBACK');process.exitCode=1;} finally {await pool.end();}
'''
        fixture = json.loads(run(master + ['exec', '-T', 'web', 'node', '--input-type=module', '-'], code))
        def login():
            status, headers, _ = request(origin + '/api/niuren/start')
            if status != 303:
                raise RuntimeError('Community login start failed')
            state_cookie = cookie(headers, 'niu_sso_state')
            status, authorized, _ = request(headers['Location'], headers={'Cookie': fixture['cookie']})
            if status != 303 or urlsplit(authorized.get('Location', '')).hostname != urlsplit(origin).hostname:
                raise RuntimeError('Main-site login authorization failed')
            callback = authorized['Location']
            status, callback_headers, _ = request(callback, headers={'Cookie': state_cookie})
            if status != 303:
                raise RuntimeError('Community ticket exchange failed')
            bootstrap = cookie(callback_headers, 'niu_sso_bootstrap')
            status, _, data = request(origin + '/api/niuren/bootstrap', headers={'Cookie': bootstrap})
            if status != 200:
                raise RuntimeError('Community bootstrap failed')
            token = json.loads(data)['token']
            if request(callback, headers={'Cookie': state_cookie})[0] != 401:
                raise RuntimeError('SSO replay protection failed')
            return token
        stage = 'main-site SSO'
        token = login()
        auth = {'Authorization': 'Bearer ' + token}
        status, _, data = request(origin + '/api/auth/me', headers=auth)
        if status != 200:
            raise RuntimeError('Community account lookup failed')
        user = json.loads(data)['data']
        second_token = login()
        status, _, second = request(origin + '/api/auth/me', headers={'Authorization': 'Bearer ' + second_token})
        if status != 200 or json.loads(second)['data']['id'] != user['id']:
            raise RuntimeError('Repeated login created a different account')
        stage = 'first-login profile prompt'
        if request(origin + '/api/niuren/profile-setup')[0] != 401:
            raise RuntimeError('Profile setup is not protected')
        status, _, setup = request(origin + '/api/niuren/profile-setup', headers=auth)
        if status != 200 or not json.loads(setup)['data']['needsSetup']:
            raise RuntimeError('New community account is missing its profile prompt')
        stage = 'local image upload'
        # GIFs deliberately stay manual: pending-content isolation is deterministic even with machine review enabled.
        image = base64.b64decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
        boundary = 'community-smoke-' + secrets.token_hex(12)
        multipart = ('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="verification.gif"\r\nContent-Type: image/gif\r\n\r\n').encode() + image + ('\r\n--' + boundary + '--\r\n').encode()
        status, _, uploaded = request(origin + '/api/upload/single', method='POST', body=multipart, headers={**auth, 'Content-Type': 'multipart/form-data; boundary=' + boundary})
        if status != 200:
            raise RuntimeError('Image upload failed')
        image_url = json.loads(uploaded)['data']['url']
        media_key = urlsplit(image_url).path.removeprefix('/api/files/')
        status, _, received = request(origin + urlsplit(image_url).path)
        if status != 200 or hashlib.sha256(received).digest() != hashlib.sha256(image).digest():
            raise RuntimeError('Uploaded image content mismatch')
        if request(origin + urlsplit(image_url).path, headers={'Range': 'bytes=0-7'})[0] != 206:
            raise RuntimeError('Media range requests failed')
        stage = 'profile save and dismissal'
        status, _, profile = request(origin + '/api/users/' + user['user_id'], method='PUT', body={'nickname': '社区资料验收', 'avatar': image_url}, headers=auth)
        if status != 200 or json.loads(profile)['data']['avatar'] != image_url:
            raise RuntimeError('Community profile save failed')
        if request(origin + '/api/niuren/profile-setup', method='POST', body={}, headers=auth)[0] != 200:
            raise RuntimeError('Profile setup completion failed')
        status, _, setup = request(origin + '/api/niuren/profile-setup', headers={'Authorization': 'Bearer ' + second_token})
        if status != 200 or json.loads(setup)['data']['needsSetup']:
            raise RuntimeError('Profile prompt repeated in another session')
        stage = 'civility notice acknowledgement'
        if request(origin + '/api/niuren/civility')[0] != 401:
            raise RuntimeError('Civility notice is not protected')
        status, _, civility = request(origin + '/api/niuren/civility', headers=auth)
        if status != 200 or not json.loads(civility)['data']['needsAck']:
            raise RuntimeError('New community account is missing the civility prompt')
        if request(origin + '/api/niuren/civility', method='POST', body={}, headers=auth)[0] != 200:
            raise RuntimeError('Civility acknowledgement failed')
        status, _, civility = request(origin + '/api/niuren/civility', headers={'Authorization': 'Bearer ' + second_token})
        if status != 200 or json.loads(civility)['data']['needsAck']:
            raise RuntimeError('Civility acknowledgement did not persist across sessions')
        stage = 'post submission and moderation'
        status, _, categories = request(origin + '/api/categories')
        category = json.loads(categories)['data'][0]['id']
        status, _, created = request(origin + '/api/posts', method='POST', body={'title': '社区接入测试（自动清理）', 'content': '图文与审核接入验收。', 'category_id': category, 'images': [image_url], 'status': 0, 'type': 1}, headers=auth)
        if status != 200:
            raise RuntimeError('Post submission failed')
        post_id = json.loads(created)['data']['id']
        status, _, detail = request(origin + '/api/posts/' + str(post_id), headers=auth)
        if status != 200 or json.loads(detail)['data']['status'] != 2:
            raise RuntimeError('Public client bypassed post review')
        if request(origin + '/api/posts/' + str(post_id))[0] != 404 or request(origin + '/api/posts?status=2')[0] != 401:
            raise RuntimeError('Pending content exposed anonymously')
        status, _, admin_login = request(origin + '/api/auth/admin/login', method='POST', body={'username': settings['COMMUNITY_ADMIN_USERNAME'], 'password': settings['COMMUNITY_ADMIN_PASSWORD']})
        if status != 200:
            raise RuntimeError('Administrator login failed')
        administrator = json.loads(admin_login)['data']['tokens']['access_token']
        status, _, _ = request(origin + '/api/admin/posts-audit/' + str(post_id) + '/approve', method='PUT', body={}, headers={'Authorization': 'Bearer ' + administrator})
        if status != 200 or request(origin + '/api/posts/' + str(post_id))[0] != 200:
            raise RuntimeError('Post approval failed')
        if request(origin + '/api/upload/video', method='POST', body=b'', headers=auth)[0] != 403:
            raise RuntimeError('Video upload unexpectedly enabled')
        stage = 'session revocation'
        revoke = pg_prefix + 'try {await pool.query(\'DELETE FROM auth_sessions WHERE id=$1 AND "userId"=$2\',' + json.dumps([fixture['sessionId'], fixture['userId']]) + ');} finally {await pool.end();}'
        run(master + ['exec', '-T', 'web', 'node', '--input-type=module', '-'], revoke)
        if request(origin + '/api/auth/me', headers=auth)[0] != 401:
            raise RuntimeError('Community session remained active after main-site logout')
        if request(origin + '/api/niuren/profile-setup', headers=auth)[0] != 401:
            raise RuntimeError('Profile setup remained accessible after main-site logout')
        print('Live checks passed: SSO, profile setup, stable identity, replay rejection, upload/Range, review, video gate and session revocation.', flush=True)
    except Exception:
        raise RuntimeError('Live community verification failed at stage: ' + stage)
    finally:
        if fixture:
            cleanup = r'''const {pool}=require('./config/config'); const fs=require('node:fs/promises'); const path=require('node:path');
const mainId=MAIN_ID, mediaKey=MEDIA_KEY;
(async()=>{try {
const [accounts]=await pool.execute('SELECT user_id FROM niuren_accounts WHERE main_id=?',[mainId]);
if(accounts.length){const id=accounts[0].user_id; const [posts]=await pool.execute('SELECT id FROM posts WHERE user_id=?',[id]);for(const post of posts)await pool.execute('DELETE FROM audit WHERE type=3 AND target_id=?',[post.id]);await pool.execute('DELETE FROM niuren_sessions WHERE main_id=?',[mainId]);await pool.execute('DELETE FROM niuren_accounts WHERE main_id=?',[mainId]);await pool.execute('DELETE FROM users WHERE id=?',[id]);}
if(mediaKey && /^(images|videos)\/[a-f0-9-]+\.(?:gif|jpe?g|png|webp)$/.test(mediaKey)){await pool.execute('DELETE FROM niuren_media WHERE media_key=?',[mediaKey]);await fs.unlink(path.join('/app/uploads',mediaKey)).catch(()=>{});}
}finally{await pool.end();}})().catch(()=>process.exitCode=1);
'''.replace('MAIN_ID', json.dumps(fixture['userId'])).replace('MEDIA_KEY', json.dumps(media_key))
            run(community + ['exec', '-T', 'backend', 'node', '-'], cleanup)
            cleanup_pg = pg_prefix + '''try {
await pool.query('DELETE FROM auth_users WHERE id=$1 AND email LIKE $2',IDS);
await pool.query('DELETE FROM interaction_identities WHERE id=$1',[HASH]);
} finally {await pool.end();}'''.replace('IDS', json.dumps([fixture['userId'], 'community-smoke-%@example.invalid'])).replace('HASH', json.dumps(fixture['hash']))
            run(master + ['exec', '-T', 'web', 'node', '--input-type=module', '-'], cleanup_pg)
            print('Temporary verification account and its community content removed; existing accounts were not changed.', flush=True)

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        sys.exit(str(error) if isinstance(error, RuntimeError) else 'Community verification failed.')
