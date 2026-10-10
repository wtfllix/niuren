import { afterEach,describe,it,expect,vi } from "vitest";
import { KookWebSocket,type Session } from "../../lib/kook/websocket";
import { KookClient } from "../../lib/kook/client";
class FakeSocket extends EventTarget {
  sent: string[] = [];
  ended = false;
  send(s: string) { this.sent.push(s); }
  close() { if (!this.ended) { this.ended = true;this.dispatchEvent(new Event("close")); } }
  receive(frame: unknown) { this.dispatchEvent(new MessageEvent("message",{data: JSON.stringify(frame)})); }
}
const active: KookWebSocket[] = [];
function fixture(initial: Session = {session_id: null,sn: 0},handler = vi.fn().mockResolvedValue(undefined)) {
  const api = new KookClient("secret");
  vi.spyOn(api,"gateway").mockResolvedValue({url: "wss://gateway.example?token=secret"});
  const sockets: FakeSocket[] = [];const urls: string[] = [];
  let session = {...initial};
  const save = vi.fn(async (s: Session) => { session = {...s}; });
  const ws = new KookWebSocket(api,{load: async () => session,save},handler,url => {
    const socket = new FakeSocket();sockets.push(socket);urls.push(url);
    return socket as unknown as WebSocket;
  },(ms,signal) => new Promise<undefined>(resolve => {
    const timer = setTimeout(done,ms);
    function done() { clearTimeout(timer);signal.removeEventListener("abort",done);resolve(undefined); }
    signal.addEventListener("abort",done,{once: true});
    if (signal.aborted) done();
  }));
  active.push(ws);
  return {api,ws,sockets,urls,save,handler,get session() { return session; }};
}
const flush = async () => { for (let i=0;i<15;i++) await Promise.resolve(); };
afterEach(() => { for (const ws of active.splice(0)) ws.stop();vi.restoreAllMocks();vi.useRealTimers(); });
describe("KOOK WebSocket protocol",() => {
  it("orders events, suppresses duplicates, and saves only successful sequence",async () => {
    vi.useFakeTimers();const f = fixture();const run = f.ws.run();await flush();
    const socket = f.sockets[0];socket.receive({s: 1,d: {code: 0,session_id: "session"}});await flush();
    socket.receive({s: 0,sn: 2,d: {id: 2}});
    socket.receive({s: 0,sn: 1,d: {id: 1}});
    socket.receive({s: 0,sn: 1,d: {id: 1}});
    await flush();expect(f.handler.mock.calls.map(c => c[0])).toEqual([{id: 1},{id: 2}]);
    expect(f.session.sn).toBe(2);
    f.ws.stop();await run;
  });
  it("heartbeats carry committed sn, handle pong and reconnect with resume on missed pong",async () => {
    vi.useFakeTimers();const random = vi.spyOn(Math,"random").mockReturnValue(0.5);
    const f = fixture({session_id: "session",sn: 7});const run = f.ws.run();await flush();
    expect(f.urls[0]).toContain("resume=1");expect(f.urls[0]).toContain("sn=7");
    f.sockets[0].receive({s: 1,d: {code: 0,session_id: "session"}});await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(JSON.parse(f.sockets[0].sent[0])).toEqual({s: 2,sn: 7});
    f.sockets[0].receive({s: 3});
    await vi.advanceTimersByTimeAsync(6000);expect(f.sockets[0].ended).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);await vi.advanceTimersByTimeAsync(1000);
    expect(f.sockets.length).toBe(2);expect(f.urls[1]).toContain("session_id=session");
    f.ws.stop();await run;random.mockRestore();
  });
  it("signal 5 resets session and fetches fresh gateway",async () => {
    vi.useFakeTimers();const f = fixture({session_id: "old",sn: 4});const run = f.ws.run();await flush();
    f.sockets[0].receive({s: 5,d: {code: 40107}});await flush();
    await vi.advanceTimersByTimeAsync(1000);await flush();
    expect(f.session).toEqual({session_id: null,sn: 0});expect(f.urls[1]).not.toContain("resume");
    expect(f.api.gateway).toHaveBeenCalledTimes(2);f.ws.stop();await run;
  });
  it("handler failure keeps last committed sn and reconnects without killing run",async () => {
    vi.useFakeTimers();const handler = vi.fn().mockRejectedValueOnce(new Error("event failed")).mockResolvedValue(undefined);
    const f = fixture({session_id: "s",sn: 1},handler);const run = f.ws.run();await flush();
    f.sockets[0].receive({s: 1,d: {code: 0,session_id: "s"}});await flush();
    f.sockets[0].receive({s: 0,sn: 2,d: "event"});await flush();
    expect(f.session.sn).toBe(1);await vi.advanceTimersByTimeAsync(1000);await flush();
    f.sockets[1].receive({s: 1,d: {code: 0,session_id: "s"}});
    f.sockets[1].receive({s: 0,sn: 2,d: "event"});await flush();
    expect(f.session.sn).toBe(2);f.ws.stop();await run;
  });
  it("HELLO timeout reconnects",async () => {
    vi.useFakeTimers();const f = fixture();const run = f.ws.run();await flush();
    await vi.advanceTimersByTimeAsync(7000);await flush();
    expect(f.sockets).toHaveLength(2);f.ws.stop();await run;
  });
});
