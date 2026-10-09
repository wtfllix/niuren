import { describe,expect,it } from "vitest";
import { KOOK_PERMISSION,PRIVATE_DENY,type PermissionState } from "../../lib/kook/permissions";
import { INVITE_ALLOW,INVITE_DENY,BOT_ALLOW,assertInviteOnlyPermissions,legacyHiddenInvitePermissions } from "../../lib/voice/permissions";
const bot="999";
const state=():PermissionState=>({permission_overwrites:[{role_id:0,allow:INVITE_ALLOW,deny:INVITE_DENY}],
  permission_users:[{user:{id:bot},allow:BOT_ALLOW,deny:0}]});
describe("visible invitation-only rooms",()=>{
  it("allows view, passive connection and speech while denying direct connection and invite creation",()=>{
    const p=state();expect(()=>assertInviteOnlyPermissions(p,bot)).not.toThrow();
    for(const bit of [KOOK_PERMISSION.VIEW_CHANNEL,KOOK_PERMISSION.VOICE_PASSIVE_CONNECT,KOOK_PERMISSION.VOICE_FREE_MIC,KOOK_PERMISSION.VOICE_SPEAK])expect(INVITE_ALLOW&bit).toBe(bit);
    for(const bit of [KOOK_PERMISSION.VOICE_CONNECT,KOOK_PERMISSION.CREATE_INVITE])expect(INVITE_DENY&bit).toBe(bit);
  });
  it.each(["role","user"])("rejects a %s override that enables direct connection",kind=>{
    const p=state();if(kind==="role")p.permission_overwrites.push({role_id:123,allow:KOOK_PERMISSION.VOICE_CONNECT,deny:0});
    else p.permission_users.push({user:{id:"456"},allow:KOOK_PERMISSION.VOICE_CONNECT,deny:0});
    expect(()=>assertInviteOnlyPermissions(p,bot)).toThrow();
  });
  it("rejects a member override that lets an observer generate their own Invite",()=>{
    const p=state();p.permission_users.push({user:{id:"456"},allow:KOOK_PERMISSION.CREATE_INVITE,deny:0});
    expect(()=>assertInviteOnlyPermissions(p,bot)).toThrow();
  });
  it("requires both visibility and denied direct connection",()=>{
    const p=state();p.permission_overwrites[0].deny=0;expect(()=>assertInviteOnlyPermissions(p,bot)).toThrow();
    p.permission_overwrites[0]={role_id:0,allow:INVITE_ALLOW&~KOOK_PERMISSION.VIEW_CHANNEL,deny:PRIVATE_DENY};
    expect(()=>assertInviteOnlyPermissions(p,bot)).toThrow();
  });
  it("recognizes the previous exact policy but rejects a connection bypass during upgrade",()=>{
    const p=state();p.permission_overwrites[0]={role_id:0,allow:INVITE_ALLOW&~KOOK_PERMISSION.VIEW_CHANNEL,deny:PRIVATE_DENY};
    p.permission_users[0].allow=BOT_ALLOW&~KOOK_PERMISSION.CREATE_INVITE;
    expect(legacyHiddenInvitePermissions(p,bot)).toBe(true);
    p.permission_overwrites.push({role_id:123,allow:KOOK_PERMISSION.VOICE_CONNECT,deny:0});
    expect(legacyHiddenInvitePermissions(p,bot)).toBe(false);
  });
});
