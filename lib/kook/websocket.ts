import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { KookClient } from "./client.ts";
import { log } from "./logger.ts";
const frameSchema = z.object({ s: z.number().int(),sn: z.number().int().nonnegative().optional(),d: z.unknown().optional() });
const helloSchema = z.object({ code: z.number().optional(),session_id: z.string().optional() });
export interface Session { session_id: string | null; sn: number; }
export interface SessionStore {
  load(): Promise<Session>;
  save(session: Session): Promise<void>;
}
export class KookWebSocket {
  private session: Session = { session_id: null,sn: 0 };
  private stopped = false;
  private socket: WebSocket | null = null;
  private abort = new AbortController();
  constructor(private readonly api: KookClient,private readonly store: SessionStore,
    private readonly handle: (event: unknown) => Promise<void>,
    private readonly makeSocket = (url: string) => new WebSocket(url),
    private readonly sleep = (ms: number,signal: AbortSignal) => delay(ms,undefined,{signal})) {}
  stop() { this.stopped = true; this.abort.abort(); this.socket?.close(); }
  connected() {return this.socket?.readyState===1;}
  async run() {
    this.session = await this.store.load();
    let attempt = 0;
    while (!this.stopped) {
      try {
        const gateway = new URL((await this.api.gateway()).url);
        if (this.stopped) break;
        if (gateway.protocol !== "wss:") throw new Error("Invalid gateway");
        gateway.searchParams.set("compress","0");
        if (this.session.session_id) {
          gateway.searchParams.set("resume","1");
          gateway.searchParams.set("session_id",this.session.session_id);
          gateway.searchParams.set("sn",String(this.session.sn));
        }
        const started = Date.now();
        await this.connect(gateway.toString());
        if (Date.now()-started > 60_000) attempt = 0;
      } catch { log("kook_ws_error"); }
      if (!this.stopped) {
        log("kook_ws_reconnect",{ attempt,sn: this.session.sn });
        try { await this.sleep(Math.min(30_000,1000*2**Math.min(attempt++,5)),this.abort.signal); }
        catch { /* shutdown */ }
      }
    }
  }
  private async connect(url: string) {
    const socket = this.makeSocket(url);
    this.socket = socket;
    let ping: ReturnType<typeof setTimeout> | undefined;
    let pong: ReturnType<typeof setTimeout> | undefined;
    let hello: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let ready = false;
    let reset = false;
    let failed = false;
    let queued = 0;
    let queue = Promise.resolve();
    const buffer = new Map<number,unknown>();
    const end = () => { if (!closed) socket.close(); };
    const sendPing = () => {
      if (closed || !ready) return;
      socket.send(JSON.stringify({ s: 2,sn: this.session.sn }));
      pong = setTimeout(end,6000);
      ping = setTimeout(sendPing,25_000+Math.random()*10_000);
    };
    await new Promise<void>((resolve) => {
      hello = setTimeout(end,6000);
      socket.addEventListener("error",end);
      socket.addEventListener("close",() => {
        closed = true;
        clearTimeout(hello); clearTimeout(ping); clearTimeout(pong);
        resolve();
      });
      socket.addEventListener("message",message => {
        // compress=0 intentionally avoids stream-compression state.
        if (typeof message.data !== "string" || message.data.length > 1_000_000) { end(); return; }
        let parsed: ReturnType<typeof frameSchema.safeParse>;
        try { parsed = frameSchema.safeParse(JSON.parse(message.data)); } catch { end(); return; }
        if (!parsed.success) { end(); return; }
        const frame = parsed.data;
        if (frame.s === 3) { clearTimeout(pong); return; }
        if (frame.s === 5) { reset = true; end(); return; }
        if (++queued > 1000) { failed = true;end();return; }
        queue = queue.then(async () => {
          if (reset || failed) return;
          if (frame.s === 1 || frame.s === 6) {
            const result = helloSchema.safeParse(frame.d);
            if (!result.success || (result.data.code !== undefined && result.data.code !== 0) || !result.data.session_id) {
              reset = true; end(); return;
            }
            if (this.session.session_id !== result.data.session_id) this.session.sn = 0;
            this.session.session_id = result.data.session_id;
            await this.store.save({...this.session});
            log("kook_ws_connected",{sn: this.session.sn,action: frame.s === 6 ? "resume" : "hello"});
            clearTimeout(hello);
            if (!ready) { ready = true; ping = setTimeout(sendPing,25_000+Math.random()*10_000); }
          } else if (frame.s === 0 && frame.sn !== undefined && frame.sn > this.session.sn) {
            buffer.set(frame.sn,frame.d);
            if (buffer.size > 1000) { end(); return; }
            while (buffer.has(this.session.sn+1)) {
              const next = this.session.sn+1;
              await this.handle(buffer.get(next));
              // Commit successful sequence before reporting it in heartbeats/resume.
              await this.store.save({ session_id: this.session.session_id,sn: next });
              this.session.sn = next;
              buffer.delete(next);
            }
          }
        }).catch(() => { failed = true; log("kook_ws_event_failed",{sn: this.session.sn}); end(); })
          .finally(() => { queued--; });
      });
    });
    await queue;
    if (reset) {
      this.session = { session_id: null,sn: 0 };
      await this.store.save({...this.session});
    }
    if (this.socket === socket) this.socket = null;
  }
}
