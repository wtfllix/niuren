import { afterAll, beforeAll, expect, it } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import pg from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { CAMPAIGN, TEMPLATE_ID, SUBJECT, ROSTER_SQL, CLAIM_SQL, ELIGIBLE_SQL, INSERT_SQL,
  assertTemplate, templateDigest, rosterDigest, validatePrior, insertParams } from "../scripts/community-launch-mail-core.mjs";

const prior={templateId:TEMPLATE_ID,subject:SUBJECT,recipient:"tested@example.com",MessageId:"test-message",RequestId:"test-request",
  acceptedAt:"2026-11-07T02:58:46Z",sendStatus:0,deliverStatus:1};
it("accepts the approved static template and rejects edits, variables and unapproved content",()=>{
  const html='<a href="https://xns.niu123.net">小牛书</a>',text="上线了";
  const template={TemplateStatus:0,TemplateContent:{Html:Buffer.from(html).toString('base64'),Text:Buffer.from(text).toString('base64')}};
  expect(()=>assertTemplate(template,templateDigest(html,text))).not.toThrow();
  expect(()=>assertTemplate({...template,TemplateStatus:1},templateDigest(html,text))).toThrow("审核");
  expect(()=>assertTemplate(template,templateDigest(html+"changed",text))).toThrow("不一致");
  expect(()=>assertTemplate({...template,TemplateContent:{Html:Buffer.from('{{username}}').toString('base64')}},"any")).toThrow("变量");
});
it("requires a confirmed matching test and binds the reviewed roster to exact addresses",()=>{
  expect(()=>validatePrior(prior)).not.toThrow();
  for(const update of [{templateId:62782},{subject:"other"},{deliverStatus:0},{MessageId:""},{acceptedAt:"bad"}])
    expect(()=>validatePrior({...prior,...update})).toThrow();
  expect(rosterDigest([{id:'a',email:'a@example.com'}])).not.toBe(rosterDigest([{id:'a',email:'b@example.com'}]));
});
let postgres,db;
beforeAll(async()=>{
  const socket=createServer();
  await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve);});
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  postgres=new EmbeddedPostgres({databaseDir:await mkdtemp(join(tmpdir(),'niuren-launch-mail-')),port,user:'postgres',password:'test-only',persistent:false,onLog:()=>{},onError:()=>{}});
  await postgres.initialise();await postgres.start();
  db=new pg.Client({connectionString:`postgresql://postgres:test-only@127.0.0.1:${port}/postgres`});await db.connect();
  await db.query(await readFile('deploy/postgres/032-mail-campaign-deliveries.sql','utf8'));
  await db.query('CREATE TABLE auth_users(id TEXT PRIMARY KEY,email TEXT,banned BOOLEAN,"emailVerified" BOOLEAN)');
  for(const row of [['1','tested@example.com',false,true],['2',' TESTED@example.com ',false,true],['3','normal@example.com',false,true],['4','banned@example.com',true,true],['5','unverified@example.com',false,false],['6',' ',false,true],['7',null,false,true]])
    await db.query('INSERT INTO auth_users VALUES($1,$2,$3,$4)',row);
},60000);
afterAll(async()=>{await db?.end();await postgres?.stop();});
it("selects all eligible registered users without requiring prediction participation, deduplicating email",async()=>{
  expect((await db.query(ROSTER_SQL)).rows).toEqual([{id:'1',email:'tested@example.com'},{id:'3',email:'normal@example.com'}]);
});
it("imports the confirmed test once and claims pending delivery only once",async()=>{
  const users=(await db.query(ROSTER_SQL)).rows;
  for(let i=0;i<2;i++) for(const user of users) await db.query(INSERT_SQL,insertParams(user,prior));
  expect((await db.query('SELECT status,message_id,deliver_status FROM mail_campaign_deliveries WHERE campaign_key=$1 AND user_id=$2',[CAMPAIGN,'1'])).rows)
    .toEqual([{status:'accepted',message_id:'test-message',deliver_status:1}]);
  expect((await db.query(CLAIM_SQL,[CAMPAIGN])).rows[0].user_id).toBe('3');
  expect((await db.query(CLAIM_SQL,[CAMPAIGN])).rowCount).toBe(0);
  await db.query("UPDATE mail_campaign_deliveries SET status='unknown' WHERE status='sending'");
  expect((await db.query(CLAIM_SQL,[CAMPAIGN])).rowCount).toBe(0);
});
it("rechecks bans, verification and email changes immediately before delivery",async()=>{
  expect((await db.query(ELIGIBLE_SQL,['3','normal@example.com'])).rowCount).toBe(1);
  await db.query("UPDATE auth_users SET banned=true WHERE id='3'");
  expect((await db.query(ELIGIBLE_SQL,['3','normal@example.com'])).rowCount).toBe(0);
  await db.query("UPDATE auth_users SET banned=false,\"emailVerified\"=false WHERE id='3'");
  expect((await db.query(ELIGIBLE_SQL,['3','normal@example.com'])).rowCount).toBe(0);
  await db.query("UPDATE auth_users SET \"emailVerified\"=true,email='changed@example.com' WHERE id='3'");
  expect((await db.query(ELIGIBLE_SQL,['3','normal@example.com'])).rowCount).toBe(0);
});
