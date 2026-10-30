// SPDX-License-Identifier: AGPL-3.0-or-later
import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
// Applied after moderation/civility to the checksum-pinned upstream source.
export async function applyPublication(source) {
  const back = path.join(source, 'express-project');
  for (const name of ['publication','publication-runtime','comment-review','migrate','publication-start']) await cp(path.join(here,name+'.cjs'),path.join(back,(name === 'publication' ? '' : 'niuren-')+name+'.cjs'));
  await cp(path.join(here,'migrations'),path.join(back,'niuren-migrations'),{recursive:true});
  function replace(input, before, after) {
    if (!input.includes(before)) throw new Error('Publication patch mismatch: ' + before.slice(0,90));
    return input.replace(before,after);
  }
  const postsFile = path.join(back,'routes/posts.js');
  let posts = await readFile(postsFile,'utf8');
  const header = "const publication = require('../niuren-publication-runtime.cjs');\n";
  function route(input, startMarker, endMarker, replacement) {
    const start = input.indexOf(startMarker), end = input.indexOf(endMarker,start);
    if (start < 0 || end < 0) throw new Error('Publication route anchor mismatch: ' + startMarker);
    return input.slice(0,start) + replacement + '\n\n' + input.slice(end);
  }
  posts = route(posts,"router.post('/', authenticateToken",'// 搜索笔记',"router.post('/', authenticateToken, publication.handler('user','create'));");
  posts = route(posts,"router.put('/:id', authenticateToken",'// 删除笔记',"router.put('/:id', authenticateToken, publication.handler('user','update'));");
  posts = route(posts,"router.delete('/:id', authenticateToken", "router.delete('/:id/collect'", "router.delete('/:id', authenticateToken, publication.handler('user','delete'));");
  await writeFile(postsFile,header+posts);
  const usersFile = path.join(back,'routes/users.js');
  await writeFile(usersFile,replace(await readFile(usersFile,'utf8'),'u.location, u.email, u.gender','u.location, u.gender'));
  const adminFile = path.join(back,'routes/admin.js');
  let admin = await readFile(adminFile,'utf8');
  const takeoverStart = admin.indexOf('// An authenticated human action takes ownership');
  const takeoverEnd = admin.indexOf('\n})',takeoverStart);
  if (takeoverStart < 0 || takeoverEnd < 0) throw new Error('Publication takeover anchor mismatch');
  admin = admin.slice(0,takeoverStart)+admin.slice(takeoverEnd+4);
  admin = route(admin,"router.put('/posts-audit/:id/approve'", "router.post('/posts-audit',", `router.put('/posts-audit/:id/approve', adminAuth, publication.handler('admin','approve'))
router.put('/posts-audit/:id/reject', adminAuth, publication.handler('admin','reject'))
`);
  for (const [url,verb,old,op] of [['/posts-audit','post','create','create'],['/posts-audit','delete','deleteMany','deleteMany'],['/posts','post','create','create'],['/posts/:id','put','update','update'],['/posts/:id','delete','deleteOne','delete'],['/posts','delete','deleteMany','deleteMany']]) {
    admin = replace(admin,`router.${verb}('${url}', adminAuth, postsHandlers.${old})`,`router.${verb}('${url}', adminAuth, publication.handler('admin','${op}'))`);
  }
  admin = route(admin,"router.put('/comments-audit/:id/approve'",'// 创建标签',`router.put('/comments-audit/:id/approve', adminAuth, publication.handler('admin','commentApprove'))
router.put('/comments-audit/:id/reject', adminAuth, publication.handler('admin','commentReject'))
`);
  // Keep the upstream list/detail query config, removing obsolete autocommit write hooks.
  admin = route(admin,'  // 创建前的自定义验证和处理','  // 自定义查询（获取详情和列表）','');
  admin = replace(admin,'const postsHandlers = createCrudHandlers(postsCrudConfig)','// Post writes are owned exclusively by publication.handler.');
  await writeFile(adminFile,header+admin);
  const uploadFile = path.join(back,'routes/upload.js');
  let uploads = await readFile(uploadFile,'utf8');
  // All four upload entry points record the identity validated by existing middleware.
  uploads = uploads.replace(/(\b(?:req\.file|file|videoFile|thumbnailFile)\.mimetype)(\s*\n\s*\);)/g, "$1, require('../publication.cjs').actorFromRequest(req, req.user.type === 'admin' ? 'admin' : 'user')$2");
  if ((uploads.match(/actorFromRequest/g) || []).length !== 4) throw new Error('Upload ownership patch mismatch');
  await writeFile(uploadFile,uploads);
  const sql = path.join(back,'scripts/init-database.sql');
  await writeFile(sql,replace(await readFile(sql,'utf8'),'1-草稿，2-待审核\'','1-草稿，2-待审核，3-审核拒绝\''));
}
