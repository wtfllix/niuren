// SPDX-License-Identifier: AGPL-3.0-or-later
// Transaction-scoped in-process capabilities. No JWT, password or network service token.
function error(message) { const e = new Error(message); e.code = 403; throw e; }
function createBotAuthority() {
  const grants = new WeakMap();
  function issue(db, context) {
    const actor = Object.freeze({ kind:'bot_service', id:String(context.botId) });
    grants.set(actor, { ...context, db });
    return actor;
  }
  function context(db, actor) {
    const grant = grants.get(actor);
    if (!grant || grant.db !== db) error('机器人执行身份无效');
    return grant;
  }
  async function authorize(db, actor) {
    const grant = context(db, actor);
    const [[bot]] = await db.execute('SELECT user_id,enabled,retired_at FROM niuren_bot_accounts WHERE id=? FOR UPDATE', [actor.id]);
    if (!bot || bot.retired_at || String(bot.user_id) !== String(grant.userId)) error('机器人已退役或身份不匹配');
    if (grant.phase === 'publish' && !bot.enabled) error('机器人已停用');
  }
  async function verifyMedia(db, actor, key) {
    context(db, actor);
    const [[grant]] = await db.execute(`SELECT bm.media_key FROM niuren_bot_media bm
      JOIN niuren_media_owners mo ON mo.media_key=bm.media_key AND mo.actor_kind='admin' AND mo.actor_id=CAST(bm.registered_by AS CHAR)
      WHERE bm.bot_id=? AND bm.media_key=? FOR SHARE`, [actor.id,key]);
    if (!grant) error('媒体未授权给此机器人');
  }
  async function guardAuthor(db, userId, actor) {
    const [[bot]] = await db.execute('SELECT id FROM niuren_bot_accounts WHERE user_id=? FOR SHARE', [userId]);
    if (bot && (!actor || actor.kind !== 'bot_service' || context(db,actor).userId !== String(userId))) error('机器人帖子请通过机器人草稿发布');
  }
  async function beforePublish(db, snap, actor) {
    await guardAuthor(db,snap.post.user_id,actor);
    if (actor?.kind === 'bot_service' && context(db,actor).phase !== 'publish') error('缺少机器人发布授权');
  }
  return { issue, revoke:actor => grants.delete(actor), context, authorize, verifyMedia, guardAuthor, beforePublish };
}
module.exports = { createBotAuthority, botAuthority:createBotAuthority() };
