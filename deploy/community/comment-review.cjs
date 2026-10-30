// SPDX-License-Identifier: AGPL-3.0-or-later
const { transaction } = require('./publication.cjs');
function createCommentReview(pool) {
  return (actor, id, approve) => transaction(pool, async db => {
    if (actor.kind !== 'admin') { const e = new Error('需要管理员权限'); e.code = 403; throw e; }
    const [[comment]] = await db.execute('SELECT id,post_id,status FROM comments WHERE id=? FOR UPDATE', [id]);
    if (!comment) return { code:404,message:'评论不存在' };
    const next = approve ? 1 : 2;
    if (approve && Number(comment.status) === 2) return { code:409,message:'评论已被拒绝，请刷新列表' };
    if (Number(comment.status) !== next) {
      if (approve) await db.execute('UPDATE comments SET status=1 WHERE id=?', [id]);
      else await db.execute('UPDATE comments SET content=?,status=2 WHERE id=?', ['违规评论',id]);
      const delta = Number(next === 1) - Number(Number(comment.status) === 1);
      if (delta) await db.execute('UPDATE posts SET comment_count=GREATEST(comment_count+?,0) WHERE id=?', [delta,comment.post_id]);
      await db.execute('UPDATE audit SET status=?,audit_time=NOW(),admin_id=? WHERE type=4 AND target_id=?', [approve ? 1 : 2,actor.id,id]);
    }
    return { code:200,message:approve ? '审核通过成功' : '拒绝成功' };
  });
}
module.exports = { createCommentReview };
