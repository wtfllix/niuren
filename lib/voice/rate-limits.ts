import { createHmac } from "node:crypto";
import type { Pool } from "pg";
import { DatabaseRepository } from "../database-locks.ts";
import { VoiceError } from "./types.ts";
import { log } from "../kook/logger.ts";
export class VoiceRateLimits extends DatabaseRepository {
  constructor(pool:Pool,private readonly secret:string) {super(pool,"voice-rate");}
  private hash(value:string) {return createHmac("sha256",this.secret).update("voice-rate:"+value).digest("hex");}
  private keys(ip:string,browser:string) {return {ip:this.hash(ip),browser:this.hash(browser)};}
  async consume(kind:"join"|"create"|"manage"|"claim"|"test",ip:string,browser:string) {
    const keys=this.keys(ip,browser);
    const rules:[string,number,number][] = kind==="join"
      ? [["join:ip:"+keys.ip,60,60],["join:browser:"+keys.browser,60,20],["join:global",60,1000]]
      : kind==="create" ? [["create:ip:"+keys.ip,600,40],["create:browser:"+keys.browser,60,2],["create:global",60,100]]
      : kind==="test" ? [["test:ip:"+keys.ip,900,10],["test:browser:"+keys.browser,900,8],["test:global",900,100]]
      : [[kind+":ip:"+keys.ip,60,120],[kind+":browser:"+keys.browser,60,20]];
    let retry=0;
    await this.transaction(async client=>{
      if (kind==="join") {
        const blocked=await client.query<{retry:number}>("SELECT CEIL(EXTRACT(EPOCH FROM expires_at-NOW()))::int AS retry FROM voice_request_limits WHERE expires_at>NOW() AND ((key=$1 AND count>=6) OR (key=$2 AND count>=100))",
          ["fail:browser:"+keys.browser,"fail:ip:"+keys.ip]);
        if (blocked.rows.length) retry=Math.max(...blocked.rows.map(r=>r.retry));
      }
      for (const [key,seconds,max] of rules.sort((a,b)=>a[0].localeCompare(b[0]))) {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["voice-limit:"+key]);
        const r=await client.query<{count:number;retry:number}>(`INSERT INTO voice_request_limits(key,count,expires_at) VALUES($1,1,NOW()+$2*INTERVAL '1 second')
          ON CONFLICT(key) DO UPDATE SET count=CASE WHEN voice_request_limits.expires_at<=NOW() THEN 1 ELSE voice_request_limits.count+1 END,
          expires_at=CASE WHEN voice_request_limits.expires_at<=NOW() THEN EXCLUDED.expires_at ELSE voice_request_limits.expires_at END
          RETURNING count,CEIL(EXTRACT(EPOCH FROM expires_at-NOW()))::int AS retry`,[key,seconds]);
        if (r.rows[0].count>max) retry=Math.max(retry,r.rows[0].retry);
      }
    });
    if (retry>0) {log("voice_rate_limited",{action:kind});throw new VoiceError("尝试过于频繁，请稍后再试。",429,retry);}
  }
  async failed(ip:string,browser:string) {
    const keys=this.keys(ip,browser);
    for (const key of ["fail:browser:"+keys.browser,"fail:ip:"+keys.ip]) {
      await this.db.query(`INSERT INTO voice_request_limits(key,count,expires_at) VALUES($1,1,NOW()+INTERVAL '15 minutes')
        ON CONFLICT(key) DO UPDATE SET count=CASE WHEN voice_request_limits.expires_at<=NOW() THEN 1 ELSE voice_request_limits.count+1 END,
        expires_at=CASE WHEN voice_request_limits.expires_at<=NOW() THEN EXCLUDED.expires_at ELSE voice_request_limits.expires_at END`,[key]);
    }
    log("voice_join_rejected");
  }
}
