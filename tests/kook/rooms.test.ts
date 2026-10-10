import { beforeAll,afterAll,beforeEach,describe,it,expect,vi } from "vitest";
import { mkdtemp,readFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import { Pool } from "pg";
import { PgRoomRepository } from "../../lib/kook/voice-rooms/repository";
import { VoiceRoomService } from "../../lib/kook/voice-rooms/service";
import { KookApiError } from "../../lib/kook/client";
import { MEMBER_ALLOW,PRIVATE_DENY,KOOK_PERMISSION } from "../../lib/kook/permissions";
import { roomName } from "../../lib/kook/voice-rooms/types";
import { ACTION,parseAction } from "../../lib/kook/actions";
import { KookEvents } from "../../lib/kook/events";
import { buildRoomDashboardCard,buildCloseConfirmationCard,buildCreateRoomCard } from "../../lib/kook/cards";
import { config,fakeApi } from "./helpers";

let postgres: EmbeddedPostgres;
let pool: Pool;
let directory: string;
let repo: PgRoomRepository;
let fake: ReturnType<typeof fakeApi>;
let service: VoiceRoomService;
let now: Date;
let events: KookEvents;
const connectionsClosed: Promise<void>[] = [];
const databaseErrors: unknown[] = [];
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(),"niuren-kook-test-"));
  const port = await new Promise<number>((resolve,reject) => {
    const s = createServer();s.once("error",reject);s.listen(0,"127.0.0.1",() => {
      const address = s.address();
      const p = typeof address === "object" && address ? address.port : 0;
      s.close(() => resolve(p));
    });
  });
  postgres = new EmbeddedPostgres({databaseDir: join(directory,"pg"),port,user: "postgres",
    password: "kook-isolated-test",persistent: false,
    postgresFlags: ["-c","listen_addresses=127.0.0.1"],onLog: () => {},onError: () => {}});
  await postgres.initialise();await postgres.start();
  pool = new Pool({host: "127.0.0.1",port,user: "postgres",password: "kook-isolated-test",database: "postgres",max: 15});
  pool.on("error",error => databaseErrors.push(error));
  pool.on("connect",client => {
    client.on("error",error => databaseErrors.push(error));
    connectionsClosed.push(new Promise(resolve => client.once("end",resolve)));
  });
  await pool.query(await readFile("deploy/postgres/033-kook-private-voice-rooms.sql","utf8"));
},60_000);
afterAll(async () => {
  await pool?.end();
  // pg Pool.end may resolve before each client socket has finished closing.
  // Wait for actual connection ends before stopping PostgreSQL.
  await Promise.all(connectionsClosed);
  await postgres?.stop();
  if (directory) await rm(directory,{recursive: true,force: true});
  expect(databaseErrors).toEqual([]);
});
beforeEach(async () => {
  await pool.query("TRUNCATE kook_voice_rooms,kook_voice_room_members,kook_bot_pending_actions,kook_bot_cards,kook_bot_entries,kook_bot_sessions");
  repo = new PgRoomRepository(pool);
  fake = fakeApi();now = new Date("2026-10-08T00:00:00Z");
  service = new VoiceRoomService(repo,fake.api,{...config},"999",() => now);
  events = new KookEvents(service,repo);
});
const create = () => service.create("1","小明");
describe("creation and private permissions",() => {
  it("creates a voice channel and verifies deny/owner allow",async () => {
    const room = await create();
    expect(room.status).toBe("ACTIVE");
    expect(fake.api.channelCreate).toHaveBeenCalledWith(expect.objectContaining({
      guild_id: "100",parent_id: "300",type: 2,limit_amount: 8,voice_quality: 2,name: "🐮 小明的牛棚",
    }));
    const state = fake.permissions.get(room.channel_id!)!;
    expect(state.permission_overwrites.find(p => p.role_id === 0)?.deny).toBe(KOOK_PERMISSION.VIEW_CHANNEL|KOOK_PERMISSION.VOICE_CONNECT);
    expect(state.permission_users.find(p => p.user?.id === "1")?.allow).toBe(MEMBER_ALLOW);
    expect(await repo.members(room.id)).toEqual(["1"]);
  });
  it("concurrent double click and a second service instance create one channel",async () => {
    const second = new VoiceRoomService(new PgRoomRepository(pool),fake.api,config,"999",() => now);
    const rooms = await Promise.all([create(),second.create("1","小明"),create()]);
    expect(new Set(rooms.map(r => r.id)).size).toBe(1);
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);
  });
  it("existing owner returns its active room",async () => {
    const first = await create();expect((await create()).id).toBe(first.id);
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);
  });
  it("guild reservation serializes the global capacity limit across owners",async () => {
    service.config.KOOK_VOICE_MAX_ACTIVE_ROOMS = 1;
    const result = await Promise.allSettled([service.create("1","A"),service.create("2","B")]);
    expect(result.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);
  });
  it("cooldown survives close and restart",async () => {
    const room = await create();await service.close(room.id,"1");
    await expect(create()).rejects.toThrow("创建太快");
    now = new Date(now.getTime()+60_000);await create();
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(2);
  });
  it("DB unique index rejects a second live owner room",async () => {
    await create();
    await expect(pool.query("INSERT INTO kook_voice_rooms(id,guild_id,owner_user_id,name,limit_amount,status) VALUES(gen_random_uuid(),'100','1','bad',8,'ACTIVE')")).rejects.toMatchObject({code: "23505"});
  });
  it("many concurrent owners cannot starve the connection pool behind advisory locks",async () => {
    const rooms = await Promise.all(Array.from({length: 20},(_,i) => service.create(String(1000+i),"牛友")));
    expect(rooms).toHaveLength(20);
    expect(await repo.live("100")).toHaveLength(20);
  });
  it("refuses a public category before channel creation",async () => {
    fake.permissions.get("300")!.permission_overwrites[0].deny = 0;
    await expect(create()).rejects.toThrow("permission");
    expect(fake.api.channelCreate).not.toHaveBeenCalled();
  });
  it("permission failure deletes the newly created channel",async () => {
    vi.mocked(fake.api.roleUpdate).mockRejectedValueOnce(new Error("permissions failed"));
    await expect(create()).rejects.toThrow("回滚");
    expect(fake.api.channelDelete).toHaveBeenCalledWith("400");
    expect(await repo.live("100")).toHaveLength(0);
  });
  it("malformed create response remains quarantined",async () => {
    vi.mocked(fake.api.channelCreate).mockResolvedValueOnce({} as never);
    await expect(create()).rejects.toThrow();
    expect((await repo.live("100"))[0].creation_uncertain).toBe(true);
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("failed rollback stays DELETING and recovers after restart",async () => {
    vi.mocked(fake.api.roleUpdate).mockRejectedValueOnce(new Error("permissions failed"));
    vi.mocked(fake.api.channelDelete).mockRejectedValueOnce(new Error("delete failed"));
    await expect(create()).rejects.toThrow();
    expect((await repo.live("100"))[0].status).toBe("DELETING");
    await service.reconcile();expect(await repo.live("100")).toHaveLength(0);
  });
  it("ambiguous channel-create timeout stays quarantined and never deletes unknown channels",async () => {
    vi.mocked(fake.api.channelCreate).mockRejectedValueOnce(new KookApiError(-1,0,true));
    await expect(create()).rejects.toThrow();
    await service.reconcile();
    expect((await repo.live("100"))[0]).toMatchObject({status: "CREATING",channel_id: null,creation_uncertain: true});
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("DB write failure after channel creation still calls rollback",async () => {
    const save = repo.save.bind(repo);let calls = 0;
    vi.spyOn(repo,"save").mockImplementation(async r => { if (++calls === 2) throw new Error("db");await save(r); });
    await expect(create()).rejects.toThrow();
    expect(fake.api.channelDelete).toHaveBeenCalledWith("400");
  });
});
describe("pending invites/removals/settings",() => {
  it("invites multiple, deduplicates, excludes owner/bot and grants all voice permissions",async () => {
    const room = await create();await service.beginPending(room.id,"1","INVITE_MEMBERS");
    expect(await service.handlePending("1","200",["2","3","2","1","999"],"")).toContain("邀请 2");
    expect(await repo.members(room.id)).toEqual(expect.arrayContaining(["1","2","3"]));
    for (const user of ["2","3"]) expect(fake.permissions.get(room.channel_id!)!.permission_users.find(p => p.user?.id === user)?.allow).toBe(MEMBER_ALLOW);
    await service.beginPending(room.id,"1","INVITE_MEMBERS");
    expect(await service.handlePending("1","200",["2"],"")).toContain("邀请 0");
  });
  it("expired or wrong-user/channel pending input has no effect",async () => {
    const room = await create();await service.beginPending(room.id,"1","INVITE_MEMBERS");
    expect(await service.handlePending("2","200",["3"],"")).toBeNull();
    expect(await service.handlePending("1","201",["3"],"")).toBeNull();
    now = new Date(now.getTime()+120_000);
    expect(await service.handlePending("1","200",["3"],"")).toBeNull();
    expect(await repo.members(room.id)).toEqual(["1"]);
  });
  it("irrelevant input keeps mention pending active",async () => {
    const room = await create();await service.beginPending(room.id,"1","INVITE_MEMBERS");
    expect(await service.handlePending("1","200",[],"hello")).toBeNull();
    expect(await repo.pending("100","1")).not.toBeNull();
  });
  it("removes invited member, kicks occupant, never removes owner/bot/nonmember",async () => {
    const room = await create();await service.beginPending(room.id,"1","INVITE_MEMBERS");
    await service.handlePending("1","200",["2"],"");
    fake.occupants.set(room.channel_id!,[{id: "2"}]);
    await service.beginPending(room.id,"1","REMOVE_MEMBERS");
    expect(await service.handlePending("1","200",["2","1","999","888"],"")).toContain("移出 1");
    expect(await repo.members(room.id)).toEqual(["1"]);
    expect(fake.api.kickout).toHaveBeenCalledWith(room.channel_id!,"2");
    expect(fake.permissions.get(room.channel_id!)!.permission_users.some(p => p.user?.id === "2")).toBe(false);
  });
  it("nonowners cannot start invite/remove/rename, update or close",async () => {
    const room = await create();
    for (const action of ["INVITE_MEMBERS","REMOVE_MEMBERS","RENAME_ROOM"] as const) await expect(service.beginPending(room.id,"2",action)).rejects.toThrow("房主");
    await expect(service.update(room.id,"2",{name: "bad"})).rejects.toThrow("房主");
    await expect(service.close(room.id,"2")).rejects.toThrow("房主");
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("a failed voice kick is retried, then closes the room if revocation cannot complete",async () => {
    const room = await create();await service.beginPending(room.id,"1","INVITE_MEMBERS");
    await service.handlePending("1","200",["2"],"");
    fake.occupants.set(room.channel_id!,[{id: "2"}]);
    vi.mocked(fake.api.kickout).mockRejectedValue(new Error("voice permission missing"));
    await service.beginPending(room.id,"1","REMOVE_MEMBERS");
    await expect(service.handlePending("1","200",["2"],"")).rejects.toThrow("关闭牛棚");
    expect(fake.api.kickout).toHaveBeenCalledTimes(2);
    expect((await repo.get(room.id))?.status).toBe("DELETED");
  });
  it("sanitizes rename and rejects empty names while preserving pending",async () => {
    const room = await create();await service.beginPending(room.id,"1","RENAME_ROOM");
    await expect(service.handlePending("1","200",[]," \n\u0000 ")).rejects.toThrow("不能为空");
    expect(await repo.pending("100","1")).not.toBeNull();
    expect(await service.handlePending("1","200",[]," 无畏\n契约\u0000开黑 ")).toContain("🐮 无畏契约开黑");
    expect((await repo.get(room.id))?.name).toBe("🐮 无畏契约开黑");
    expect(Array.from(roomName("牛".repeat(100))).length).toBeLessThan(45);
  });
  it("validates capacity and strict dynamic button values",async () => {
    const room = await create();
    await service.update(room.id,"1",{capacity: 12});
    expect(fake.api.channelUpdate).toHaveBeenCalledWith({channel_id: room.channel_id,limit_amount: 12});
    for (const value of [1,13,Infinity,8.5]) await expect(service.update(room.id,"1",{capacity: value})).rejects.toThrow("无效");
    for (const value of ["voice_room:capacity:999","voice_room:capacity:08","voice_room:capacity:8x","voice_room:capacity:-1"]) expect(parseAction(value,12)).toBeNull();
  });
});
describe("close, occupancy and recovery",() => {
  it("owner close removes durable members/pending; repeated close does not repeat API",async () => {
    const room = await create();await service.beginPending(room.id,"1","INVITE_MEMBERS");
    await Promise.all([service.close(room.id,"1"),service.close(room.id,"1")]);
    expect(fake.api.channelDelete).toHaveBeenCalledTimes(1);
    expect((await repo.get(room.id))?.status).toBe("DELETED");
    expect(await repo.members(room.id)).toEqual([]);
    expect(await repo.pending("100","1")).toBeNull();
    await expect(service.update(room.id,"1",{name: "stale"})).rejects.toThrow("已关闭");
  });
  it("empty room before TTL stays and at TTL deletes",async () => {
    const room = await create();now = new Date(now.getTime()+599_999);
    await service.cleanup();expect((await repo.get(room.id))?.status).toBe("ACTIVE");
    now = new Date(now.getTime()+1);await service.cleanup();
    expect((await repo.get(room.id))?.status).toBe("DELETED");
  });
  it("occupancy clears the timer and next empty period starts afresh",async () => {
    const room = await create();now = new Date(now.getTime()+600_000);
    fake.occupants.set(room.channel_id!,[{id: "1"}]);await service.cleanup();
    expect((await repo.get(room.id))?.empty_since).toBeNull();
    fake.occupants.set(room.channel_id!,[]);await service.cleanup();
    expect((await repo.get(room.id))?.empty_since).toEqual(now);
    now = new Date(now.getTime()+599_999);await service.cleanup();
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("join events reset occupancy between scans",async () => {
    const room = await create();await service.observeOccupancy(room.channel_id!);
    expect((await repo.get(room.id))?.empty_since).toBeNull();
  });
  it("API failures never count as empty and reset unobserved intervals",async () => {
    const room = await create();now = new Date(now.getTime()+600_000);
    vi.mocked(fake.api.channelUsers).mockRejectedValueOnce(new Error("network"));
    await service.cleanup();
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
    expect((await repo.get(room.id))?.empty_since).toBeNull();
  });
  it("last occupancy check prevents deleting a just-used room",async () => {
    const room = await create();now = new Date(now.getTime()+600_000);
    vi.mocked(fake.api.channelUsers).mockResolvedValueOnce([]).mockResolvedValueOnce([{id: "1"}]);
    await service.cleanup();expect((await repo.get(room.id))?.empty_since).toBeNull();
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("active existing channel survives restart and resets uncertain downtime",async () => {
    const room = await create();now = new Date(now.getTime()+900_000);
    await service.reconcile(true);
    expect((await repo.get(room.id))?.status).toBe("ACTIVE");
    expect((await repo.get(room.id))?.empty_since).toBeNull();
  });
  it("missing active channel becomes deleted; unknown category channel is untouched",async () => {
    const room = await create();fake.channels.delete(room.channel_id!);
    fake.channels.set("777",{id: "777",guild_id: "100",parent_id: "300",type: 2,is_category: false});
    await service.reconcile();
    expect((await repo.get(room.id))?.status).toBe("DELETED");
    expect(fake.channels.has("777")).toBe(true);
    expect(fake.api.channelDelete).not.toHaveBeenCalled();
  });
  it("reconcile rolls back known CREATING and resumes DELETING",async () => {
    const room = await create();room.status = "CREATING";await repo.save(room);
    await service.reconcile();expect((await repo.get(room.id))?.status).toBe("DELETED");
    now = new Date(now.getTime()+60_000);
    const another = await create();another.status = "DELETING";await repo.save(another);
    await service.reconcile();expect((await repo.get(another.id))?.status).toBe("DELETED");
  });
  it("reconcile repairs inherited public role/unknown user overrides",async () => {
    const room = await create();const p = fake.permissions.get(room.channel_id!)!;
    p.permission_overwrites.push({role_id: 77,allow: PRIVATE_DENY,deny: 0});
    p.permission_users.push({user: {id: "55"},allow: MEMBER_ALLOW,deny: 0});
    await service.reconcile();
    expect(p.permission_overwrites.some(r => r.role_id === 77)).toBe(false);
    expect(p.permission_users.some(r => r.user?.id === "55")).toBe(false);
  });
});
describe("KOOK cards, event authorization and fixed entry",() => {
  const mention = (extra: Record<string,unknown> = {}) => ({
    type: 9,channel_type: "GROUP",target_id: "200",author_id: "1",content: "(met)999(met)",
    extra: {guild_id: "100",mention: ["999"],...extra},
  });
  it("@bot opens a private Card; wrong channel, bot or guild is ignored",async () => {
    await events.handle(mention());
    expect(fake.api.directMessage).toHaveBeenCalledTimes(1);
    await events.handle({...mention(),target_id: "201"});
    await events.handle({...mention(),author_id: "999"});
    await events.handle(mention({guild_id: "101"}));
    await events.handle(mention({author: {bot: true}}));
    expect(fake.api.directMessage).toHaveBeenCalledTimes(1);
  });
  it("temporary sends temp_target_id; API rejection falls back to private Card",async () => {
    service.config.KOOK_CARD_DELIVERY = "temporary";
    await events.send("1",buildCreateRoomCard());
    expect(fake.api.messageCreate).toHaveBeenCalledWith(expect.objectContaining({temp_target_id: "1"}));
    vi.mocked(fake.api.messageCreate).mockRejectedValueOnce(new Error("temporary unsupported"));
    await events.send("1",buildCreateRoomCard());expect(fake.api.directMessage).toHaveBeenCalledTimes(1);
  });
  it("fixed entry initialization is admin-only, pinned once and persistent",async () => {
    await expect(events.initialize("1",false)).rejects.toThrow("管理员");
    await events.initialize("900",false);await events.initialize("900",false);
    expect(fake.api.messageCreate).toHaveBeenCalledTimes(1);
    expect(fake.api.messagePin).toHaveBeenCalledTimes(1);
    const entry = (await pool.query("SELECT * FROM kook_bot_entries")).rows[0];
    expect(entry.pinned).toBe(true);
    await events.button({msg_id: entry.msg_id,user_id: "1",target_id: "200",value: ACTION.CREATE});
    expect(fake.api.channelCreate).toHaveBeenCalledTimes(1);
  });
  it("rebuild invalidates the old fixed Card",async () => {
    await events.initialize("900",false);
    const old = (await pool.query("SELECT * FROM kook_bot_entries")).rows[0];
    await events.initialize("900",true);
    expect(await repo.card(old.msg_id)).toBeNull();
    await expect(events.button({msg_id: old.msg_id,user_id: "1",target_id: "200",value: ACTION.CREATE})).rejects.toThrow("失效");
  });
  it("stale room Card cannot modify a newly created room; nonowner cannot click",async () => {
    const room = await create();await events.send("1",buildRoomDashboardCard(room,0),room);
    const card = (await pool.query("SELECT * FROM kook_bot_cards")).rows[0];
    await expect(events.button({msg_id: card.msg_id,user_id: "2",value: ACTION.CLOSE,target_id: ""})).rejects.toThrow("房主");
    await service.close(room.id,"1");now = new Date(now.getTime()+60_000);await create();
    await expect(events.button({msg_id: card.msg_id,user_id: "1",value: ACTION.SETTINGS,target_id: ""})).rejects.toThrow("已关闭");
  });
  it("forged capacity/close-confirm on the wrong Card is rejected",async () => {
    const room = await create();await events.send("1",buildRoomDashboardCard(room,0),room);
    const c = (await pool.query("SELECT * FROM kook_bot_cards")).rows[0];
    for (const value of ["voice_room:capacity:12",ACTION.CONFIRM])
      await expect(events.button({msg_id: c.msg_id,user_id: "1",value,target_id: ""})).rejects.toThrow("按钮");
  });
  it("Card groups never exceed four return-val buttons",() => {
    for (const card of [buildRoomDashboardCard({name: "🐮 牛棚",limit_amount: 8} as never,3),buildCloseConfirmationCard(),buildCreateRoomCard()]) {
      for (const group of JSON.parse(card.content)[0].modules.filter((m: {type: string}) => m.type === "action-group")) {
        expect(group.elements.length).toBeLessThanOrEqual(4);
        expect(group.elements.every((b: {click: string}) => b.click === "return-val")).toBe(true);
      }
    }
  });
});
