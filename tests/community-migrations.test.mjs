import { describe,it,expect,vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {migrate}=require('../deploy/community/migrate.cjs');
function fixture(){
 const ledger=[];
 const db={execute:vi.fn(async(sql,v=[])=>{
  if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
  if(sql.startsWith('SELECT version'))return [structuredClone(ledger)];
  if(sql.startsWith('INSERT INTO niuren_schema')){ledger.push({version:v[0],filename:v[1],checksum:v[2],state:'dirty'});return [{}]}
  if(sql.startsWith('UPDATE niuren_schema')){ledger.find(r=>r.version===v[0]).state='applied';return [{}]}
  return [{}];
 }),query:vi.fn(),release:vi.fn()};
 return {ledger,db,pool:{getConnection:async()=>db}};
}
async function files(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'niuren-migration-test-'));try{await fs.writeFile(path.join(dir,'001-base.sql'),'CREATE TABLE example (id INT);');await fn(dir)}finally{await fs.rm(dir,{recursive:true,force:true})}}
describe('V1-A versioned MySQL migrations',()=>{
 it('records checksums and skips applied SQL on repeated execution',()=>files(async dir=>{const s=fixture();await migrate(s.pool,dir);await migrate(s.pool,dir);expect(s.ledger).toHaveLength(1);expect(s.ledger[0]).toMatchObject({version:'001',state:'applied'});expect(s.ledger[0].checksum).toMatch(/^[a-f0-9]{64}$/);expect(s.db.query).toHaveBeenCalledOnce();expect(s.db.release).toHaveBeenCalledTimes(2)}));
 it('refuses changed applied SQL before applying any new migration',()=>files(async dir=>{const s=fixture();await migrate(s.pool,dir);await fs.writeFile(path.join(dir,'001-base.sql'),'CREATE TABLE changed(id INT);');await fs.writeFile(path.join(dir,'002-next.sql'),'CREATE TABLE next(id INT);');await expect(migrate(s.pool,dir)).rejects.toThrow('mismatch');expect(s.db.query).toHaveBeenCalledOnce();expect(s.ledger).toHaveLength(1)}));
 it('refuses missing or renamed applied files',()=>files(async dir=>{const s=fixture();await migrate(s.pool,dir);await fs.rename(path.join(dir,'001-base.sql'),path.join(dir,'001-rename.sql'));await expect(migrate(s.pool,dir)).rejects.toThrow('mismatch')}));
 it('stops after failed DDL, retaining dirty state to prevent unsafe reruns',()=>files(async dir=>{const s=fixture();await fs.writeFile(path.join(dir,'002-next.sql'),'CREATE TABLE next(id INT);');s.db.query.mockRejectedValueOnce(new Error('DDL failed'));await expect(migrate(s.pool,dir)).rejects.toThrow('DDL failed');expect(s.ledger[0].state).toBe('dirty');expect(s.db.query).toHaveBeenCalledOnce();await expect(migrate(s.pool,dir)).rejects.toThrow('dirty');expect(s.db.query).toHaveBeenCalledOnce();expect(s.db.release).toHaveBeenCalledTimes(2)}));
 it('refuses duplicate version numbers',()=>files(async dir=>{const s=fixture();await fs.writeFile(path.join(dir,'001-duplicate.sql'),'SELECT 1;');await expect(migrate(s.pool,dir)).rejects.toThrow('Duplicate');expect(s.db.query).not.toHaveBeenCalled()}));
 it('refuses backfilled migrations below the applied high-water mark',()=>files(async dir=>{const s=fixture();await fs.rename(path.join(dir,'001-base.sql'),path.join(dir,'002-base.sql'));await migrate(s.pool,dir);await fs.writeFile(path.join(dir,'001-late.sql'),'CREATE TABLE late(id INT);');await expect(migrate(s.pool,dir)).rejects.toThrow('Out-of-order');expect(s.db.query).toHaveBeenCalledOnce()}));
 it('fails when an exclusive database migration lock cannot be obtained',()=>files(async dir=>{const s=fixture();s.db.execute.mockResolvedValueOnce([[{acquired:0}]]);await expect(migrate(s.pool,dir)).rejects.toThrow('lock');expect(s.db.query).not.toHaveBeenCalled();expect(s.db.release).toHaveBeenCalledOnce()}));
});
