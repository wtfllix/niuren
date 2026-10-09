import { describe,expect,it } from "vitest";
import { KOOK_PERMISSION,PRIVATE_DENY,type PermissionState } from "../../lib/kook/permissions";
import { OPEN_VOICE_ALLOW,OPEN_VOICE_DENY,BOT_ALLOW,assertOpenVoicePermissions,previousVoicePermissions } from "../../lib/voice/permissions";
const bot="999";
const state=():PermissionState=>({permission_overwrites:[{role_id:0,allow:OPEN_VOICE_ALLOW,deny:OPEN_VOICE_DENY}],
  permission_users:[{user:{id:bot},allow:BOT_ALLOW,deny:0}]});
describe("open voice rooms",()=>{
  it("allows everyone to view, connect, speak and create invitations",()=>{
    expect(()=>assertOpenVoicePermissions(state(),bot)).not.toThrow();
    for(const bit of [KOOK_PERMISSION.VIEW_CHANNEL,KOOK_PERMISSION.VOICE_CONNECT,KOOK_PERMISSION.VOICE_PASSIVE_CONNECT,KOOK_PERMISSION.VOICE_FREE_MIC,KOOK_PERMISSION.VOICE_SPEAK,KOOK_PERMISSION.CREATE_INVITE])expect(OPEN_VOICE_ALLOW&bit).toBe(bit);
    expect(OPEN_VOICE_DENY).toBe(0);
  });
  it.each([KOOK_PERMISSION.VIEW_CHANNEL,KOOK_PERMISSION.VOICE_CONNECT,KOOK_PERMISSION.VOICE_SPEAK])("rejects a room which still denies required permission %i",bit=>{
    const p=state();p.permission_overwrites[0].deny=bit;expect(()=>assertOpenVoicePermissions(p,bot)).toThrow();
  });
  it.each(["role","user"])("rejects a %s override which grants channel management",kind=>{
    const p=state();if(kind==="role")p.permission_overwrites.push({role_id:123,allow:KOOK_PERMISSION.MANAGE_CHANNEL,deny:0});
    else p.permission_users.push({user:{id:"456"},allow:KOOK_PERMISSION.MANAGE_CHANNEL,deny:0});
    expect(()=>assertOpenVoicePermissions(p,bot)).toThrow();
  });
  it("recognizes both historical policies but doesn't widen unknown management grants",()=>{
    const p=state(),blocked=KOOK_PERMISSION.VOICE_CONNECT|KOOK_PERMISSION.CREATE_INVITE;
    p.permission_overwrites[0]={role_id:0,allow:OPEN_VOICE_ALLOW&~(KOOK_PERMISSION.VIEW_CHANNEL|blocked),deny:PRIVATE_DENY};
    p.permission_users[0].allow=BOT_ALLOW&~KOOK_PERMISSION.CREATE_INVITE;
    expect(previousVoicePermissions(p,bot)).toBe(true);
    p.permission_overwrites[0]={role_id:0,allow:OPEN_VOICE_ALLOW&~blocked,deny:blocked};p.permission_users[0].allow=BOT_ALLOW;
    expect(previousVoicePermissions(p,bot)).toBe(true);
    p.permission_overwrites.push({role_id:123,allow:KOOK_PERMISSION.MANAGE_CHANNEL,deny:0});
    expect(previousVoicePermissions(p,bot)).toBe(false);
  });
});
