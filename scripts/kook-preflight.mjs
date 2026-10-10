// Read-only. Invoke with node --env-file=/path/to/test.env after kook:build.
import { KookClient } from "../.local/kook-bot/kook/client.js";
import { loadKookConfig } from "../.local/kook-bot/kook/config.js";
import { assertPrivatePermissions,PRIVATE_DENY,KOOK_PERMISSION } from "../.local/kook-bot/kook/permissions.js";
const config = loadKookConfig();
const api = new KookClient(config.KOOK_BOT_TOKEN);
async function check(stage, work) {
  try { const result = await work();console.log(JSON.stringify({stage,ok: true,...result}));return result; }
  catch (error) {
    console.log(JSON.stringify({stage,ok: false,code: error.code,status: error.status}));
    process.exitCode = 1;return null;
  }
}
const me = await check("bot_identity",async () => {
  const user = await api.me();return {bot_id: user.id,bot: user.bot};
});
await check("service_channel",async () => {
  const channel = await api.channelView(config.KOOK_SERVICE_CHANNEL_ID);
  const result = {actual_guild_id: channel.guild_id,actual_type: channel.type,is_category: channel.is_category,
    text_channel: channel.type === 1 && !channel.is_category,guild_matches: String(channel.guild_id) === config.KOOK_GUILD_ID};
  if (!result.text_channel || !result.guild_matches) process.exitCode = 1;
  return result;
});
await check("private_category",async () => {
  const category = await api.channelView(config.KOOK_PRIVATE_CATEGORY_ID);
  const result = {actual_guild_id: category.guild_id,is_category: category.is_category,
    guild_matches: String(category.guild_id) === config.KOOK_GUILD_ID};
  if (!result.is_category || !result.guild_matches) process.exitCode = 1;
  return result;
});
if (me) await check("private_permissions",async () => {
  const state = await api.permissions(config.KOOK_PRIVATE_CATEGORY_ID);
  const everyone = state.permission_overwrites.find(p => String(p.role_id) === "0");
  const checks = {
    default_denies_view: !!everyone && (everyone.deny & KOOK_PERMISSION.VIEW_CHANNEL) !== 0,
    default_denies_connect: !!everyone && (everyone.deny & KOOK_PERMISSION.VOICE_CONNECT) !== 0,
    roles_explicitly_allowing_access: state.permission_overwrites.filter(p => p.allow & PRIVATE_DENY).map(p => p.role_id),
    unexpected_user_allows: state.permission_users.filter(p => (p.allow & PRIVATE_DENY) && (p.user?.id ?? p.user_id) !== me.bot_id).length,
  };
  let ready = true;try { assertPrivatePermissions(state,[me.bot_id]); } catch { ready = false;process.exitCode = 1; }
  return {default_private: ready,...checks};
});
