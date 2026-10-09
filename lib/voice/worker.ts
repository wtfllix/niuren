import { setTimeout as delay } from "node:timers/promises";
import { getDatabasePool } from "../database-pool.ts";
import { KookClient } from "../kook/client.ts";
import { KookWebSocket,type Session } from "../kook/websocket.ts";
import { log } from "../kook/logger.ts";
import { loadVoiceConfig } from "./config.ts";
import { VoiceRepository } from "./repository.ts";
import { VoiceService } from "./service.ts";
import { VoiceEvents } from "./events.ts";

async function main() {
  const config=loadVoiceConfig();
  const pool=getDatabasePool();
  if (!pool) throw new Error("Voice database required");
  pool.on("error",()=>log("voice_database_error"));
  const singleton=await pool.connect();
  let stopped=false;
  const abort=new AbortController();
  let socket:KookWebSocket | undefined;
  const stop=()=>{stopped=true;abort.abort();socket?.stop();};
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
  singleton.on("error",()=>{log("voice_worker_lock_lost");stop();});
  try {
    // Same gateway ownership lock as the legacy bot, so both cannot run together.
    const lock=await singleton.query<{locked:boolean}>("SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked",["kook:worker:"+config.KOOK_GUILD_ID]);
    if (!lock.rows[0].locked) throw new Error("Gateway worker already running");
    await pool.query("SELECT id FROM voice_sessions LIMIT 0"); // Never migrate at startup.
    const api=new KookClient(config.KOOK_BOT_TOKEN);
    let bot:string | undefined;
    while (!stopped && !bot) {
      try {bot=(await api.me()).id;}
      catch {log("voice_startup_retry");try {await delay(30_000,undefined,{signal:abort.signal});} catch {}}
    }
    if (!bot || stopped) return;
    const service=new VoiceService(new VoiceRepository(pool),api,config,bot);
    await service.assertCategory();
    await service.reconcile(true);
    if (stopped) return;
    const events=new VoiceEvents(service);
    socket=new KookWebSocket(api,{
      async load() {
        return (await pool.query<Session>("SELECT session_id,sn::float8 AS sn FROM voice_worker_sessions WHERE guild_id=$1",[config.KOOK_GUILD_ID])).rows[0] ?? {session_id:null,sn:0};
      },
      async save(session) {
        await pool.query("INSERT INTO voice_worker_sessions(guild_id,session_id,sn) VALUES($1,$2,$3) ON CONFLICT(guild_id) DO UPDATE SET session_id=EXCLUDED.session_id,sn=EXCLUDED.sn,updated_at=NOW()",
          [config.KOOK_GUILD_ID,session.session_id,session.sn]);
      },
    },event=>events.handle(event));
    const maintenance=async ()=>{
      let scans=0;
      while (!stopped) {
        try {
          if (scans++%5===0) await service.reconcile();
          await service.cleanup();
          await pool.query("DELETE FROM voice_worker_events WHERE created_at<NOW()-INTERVAL '7 days'");
          await pool.query("DELETE FROM voice_request_limits WHERE expires_at<NOW()-INTERVAL '1 day'");
          if (socket?.connected()) await pool.query("UPDATE voice_worker_sessions SET updated_at=NOW() WHERE guild_id=$1",[config.KOOK_GUILD_ID]);
        } catch {log("voice_maintenance_failed");}
        try {await delay(60_000,undefined,{signal:abort.signal});} catch {}
      }
    };
    log("voice_worker_started",{guild_id:config.KOOK_GUILD_ID});
    await Promise.all([socket.run(),maintenance()]);
  } finally {stop();singleton.release(true);await pool.end();}
}
main().catch(()=>{log("voice_worker_start_failed");process.exitCode=1;});
