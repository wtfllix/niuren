import { setTimeout as delay } from "node:timers/promises";
import { getDatabasePool } from "../database-pool.ts";
import { KookClient } from "./client.ts";
import { loadKookConfig } from "./config.ts";
import { KookEvents } from "./events.ts";
import { ACTION } from "./actions.ts";
import { buildCard } from "./cards.ts";
import { log } from "./logger.ts";
import { KookWebSocket, type Session } from "./websocket.ts";
import { PgRoomRepository } from "./voice-rooms/repository.ts";
import { VoiceRoomService } from "./voice-rooms/service.ts";

async function main() {
  const config = loadKookConfig();
  const cardSmoke = process.argv.includes("--card-smoke");
  const pool = getDatabasePool();
  if (!pool) throw new Error("DATABASE_URL required");
  pool.on("error",() => log("kook_database_error"));
  const singleton = await pool.connect();
  let stopped = false;
  const abort = new AbortController();
  let ws: KookWebSocket | undefined;
  const stop = () => { stopped = true; abort.abort(); ws?.stop(); };
  process.once("SIGINT",stop); process.once("SIGTERM",stop);
  // Losing the lock connection must stop this worker; another process may acquire it.
  singleton.on("error",() => { log("kook_worker_lock_lost"); stop(); });
  try {
    const lock = await singleton.query<{locked: boolean}>("SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked",["kook:worker:"+config.KOOK_GUILD_ID]);
    if (!lock.rows[0].locked) throw new Error("KOOK worker already running");
    // Never run schema migrations automatically.
    await pool.query("SELECT id FROM kook_voice_rooms LIMIT 0");
    const repo = new PgRoomRepository(pool);
    const api = new KookClient(config.KOOK_BOT_TOKEN);
    let botId: string | undefined;
    while (!stopped && !botId) {
      try { botId = (await api.me()).id; }
      catch { log("kook_startup_retry"); try { await delay(30_000,undefined,{signal: abort.signal}); } catch {} }
    }
    if (!botId || stopped) return;
    const service = new VoiceRoomService(repo,api,config,botId);
    const events = new KookEvents(service,repo);
    // Reject service channel/category misconfiguration before accepting commands.
    const channel = await api.channelView(config.KOOK_SERVICE_CHANNEL_ID);
    if (channel.guild_id !== config.KOOK_GUILD_ID || channel.type !== 1 || channel.is_category) throw new Error("Invalid service channel");
    if (!cardSmoke) {
      await service.assertCategory();
      await service.reconcile(true);
    }
    if (stopped) return;
    ws = new KookWebSocket(api,{
      async load() {
        const r = await pool.query<Session>("SELECT session_id,sn::float8 AS sn FROM kook_bot_sessions WHERE guild_id=$1",[config.KOOK_GUILD_ID]);
        return r.rows[0] ?? { session_id: null,sn: 0 };
      },
      async save(session) {
        await pool.query("INSERT INTO kook_bot_sessions(guild_id,session_id,sn) VALUES($1,$2,$3) ON CONFLICT(guild_id) DO UPDATE SET session_id=EXCLUDED.session_id,sn=EXCLUDED.sn,updated_at=NOW()",
          [config.KOOK_GUILD_ID,session.session_id,session.sn]);
      },
    },event => cardSmoke ? events.handleCardSmoke(event) : events.handle(event));
    log("kook_worker_started",{guild_id: config.KOOK_GUILD_ID});
    let scans = 0;
    const maintenance = async () => {
      while (!stopped) {
        try {
          await events.expirePublicCards();
          if (cardSmoke) { await repo.prune(service.now()); }
          else {
            // Repair durable member intent and unfinished deletes periodically.
            if (scans++ % 5 === 0) await service.reconcile();
            await service.cleanup();
          }
        } catch { log("kook_maintenance_failed"); }
        try { await delay(60_000,undefined,{ signal: abort.signal }); } catch {}
      }
    };
    const connection = ws.run();
    if (cardSmoke) {
      for (const admin of config.KOOK_ADMIN_USER_IDS) {
        for (const delivery of ["temporary","direct"] as const) {
          await events.send(admin,buildCard("🧪 " + (delivery === "temporary" ? "临时" : "私聊") + " Card 点击测试",
            "请点击测试按钮。这个测试进程只处理帮助按钮，不创建或修改频道。",[
              {label: "测试 return-val",value: ACTION.HELP},
            ]),null,delivery);
        }
      }
      log("kook_smoke_ready",{guild_id: config.KOOK_GUILD_ID});
    }
    await Promise.all([connection,maintenance()]);
  } finally {
    stop();
    // Connection release drops the singleton lock, including on abnormal shutdown.
    singleton.release(true);
    await pool.end();
  }
}
main().catch(() => { log("kook_worker_start_failed"); process.exitCode = 1; });
