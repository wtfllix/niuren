import {describe,it,expect,vi} from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createIngress,secretHash,requestHash,externalInput}=require('../deploy/community/bot-ingress.cjs');
const workflow={workflow_id:'daily-esports',bot_id:3};
const body={bot_id:3,workflow_id:'daily-esports',external_id:'news-2026-10-29',title:'赛事日报',content:'今日赛况',category_id:1,media_ids:['images/a.png'],source_urls:['https://example.test/source']};

describe('n8n bot ingress validation',()=>{
  for(const operation of ['createDraft','mediaContext','bindMedia']){
    for(const missingSettings of [false,true]){
      it(`${operation} rejects ${missingSettings?'missing pause settings':'a credential rotated after authentication'} before writes`,async()=>{
        const authenticated={...workflow,secret_hash:secretHash('old-key')};
        const current={...workflow,secret_hash:secretHash('new-key'),enabled:1,bot_enabled:1};
        const db={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),
          execute:vi.fn(async sql=>{
            if(sql.startsWith('SELECT pause_all'))return [missingSettings?[]:[{pause_all:0}]];
            if(sql.startsWith('SELECT w.*'))return [[current]];
            throw new Error('unexpected write');
          })};
        const ingress=createIngress({pool:{getConnection:async()=>db},bots:{}});
        const action=operation==='createDraft'?()=>ingress.createDraft(authenticated,body,{nonce:'nonce-1234567890'}):
          operation==='mediaContext'?()=>ingress.mediaContext(authenticated,3,'nonce-1234567890'):
            ()=>ingress.bindMedia(authenticated,3,'images/a.png',{});
        await expect(action()).rejects.toMatchObject({code:missingSettings?423:401});
        expect(db.commit).not.toHaveBeenCalled();expect(db.rollback).toHaveBeenCalledOnce();
        expect(db.execute.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);
      });
    }
  }
  it('normalizes an authorized external content request',()=>{
    expect(externalInput(workflow,body)).toMatchObject({workflow_id:'daily-esports',bot_id:'3',external_id:'news-2026-10-29',media_ids:['images/a.png']});
    expect(requestHash(externalInput(workflow,body))).toMatch(/^[a-f0-9]{64}$/);
  });
  it('rejects workflow and bot mismatches',()=>{
    expect(()=>externalInput(workflow,{...body,workflow_id:'other'})).toThrow();
    expect(()=>externalInput(workflow,{...body,bot_id:4})).toThrow();
  });
  it('rejects unsupported fields, arbitrary media URLs and unsafe source URLs',()=>{
    expect(()=>externalInput(workflow,{...body,approved:true})).toThrow();
    expect(()=>externalInput(workflow,{...body,media_ids:['https://evil.test/a.png']})).toThrow();
    expect(()=>externalInput(workflow,{...body,content:'<img src="/api/files/images/a.png">'})).toThrow();
    expect(()=>externalInput(workflow,{...body,source_urls:['https://user:pass@example.test/']})).toThrow();
    expect(()=>externalInput(workflow,{...body,source_urls:['file:///etc/passwd']})).toThrow();
  });
  it('hashes API keys without persisting plaintext',()=>{
    expect(secretHash('n8n_secret')).toMatch(/^[a-f0-9]{64}$/);
    expect(secretHash('n8n_secret')).not.toContain('secret');
  });
  it('ships additive workflow, idempotency and nonce tables only',async()=>{
    const sql=await fs.readFile(path.join(import.meta.dirname,'../deploy/community/migrations/005-bot-ingress.sql'),'utf8');
    expect(sql).toContain('CREATE TABLE niuren_bot_workflows');
    expect(sql).toContain('CREATE TABLE niuren_bot_external_requests');
    expect(sql).toContain('PRIMARY KEY(workflow_id,external_id)');
    expect(sql).toContain('CREATE TABLE niuren_bot_request_nonces');
    expect(sql).not.toMatch(/DROP TABLE|ALTER TABLE/);
  });
  it('enforces bot API body limits at the community reverse proxy',async()=>{
    const nginx=await fs.readFile(path.join(import.meta.dirname,'../deploy/community/install-site.py'),'utf8');
    expect(nginx).toContain('location = /api/internal/bot-content');
    expect(nginx).toContain('client_max_body_size 128k');
    expect(nginx).toContain('location = /api/internal/bot-media');
    expect(nginx).toContain('client_max_body_size 10m');
    expect(nginx).toContain('limit_req zone=niuren_per_ip');
  });
});
