// SPDX-License-Identifier: AGPL-3.0-or-later
const { pool } = require('./config/config');
const { createPublication, actorFromRequest } = require('./publication.cjs');
const service = createPublication({ pool, botAuthority: require('./niuren-bot-authority.cjs').botAuthority, moderation: require('./niuren-moderation-runtime.cjs'),
  sanitizeContent: require('./utils/contentSecurity').sanitizeContent });
const reviewComment = require('./niuren-comment-review.cjs').createCommentReview(pool);
function handler(kind, operation) {
  return async (req, res) => {
    try {
      const actor = actorFromRequest(req, kind);
      const id = req.params.id;
      const key = req.get('Idempotency-Key') || null;
      let result;
      if (operation === 'create') result = await service.create(actor, req.body, key);
      else if (operation === 'update') result = await service.update(actor, id, req.body, key);
      else if (operation === 'delete') result = await service.remove(actor, [id]);
      else if (operation === 'deleteMany') result = await service.remove(actor, req.body.ids);
      else if (operation.startsWith('comment')) result = await reviewComment(actor, id, operation === 'commentApprove');
      else result = await service[operation](actor, id);
      // Preserve upstream administrator CRUD envelopes as well as public user envelopes.
      if (kind === 'admin' && result.code === 200) {
        if (operation === 'create') result = { ...result, message:'笔记创建成功' };
        if (operation === 'update') result = { code:200, message:'笔记更新成功' };
        if (operation === 'delete') result = { code:200, message:'笔记删除成功' };
        if (operation === 'deleteMany') {
          const deletedCount = new Set(req.body.ids.map(String)).size;
          result = { code:200, message:`成功删除${deletedCount}个笔记`, data:{ deletedCount } };
        }
      }
      return res.status(result.code).json(result);
    } catch (error) {
      const code = [400,403,404,409].includes(error.code) ? error.code : 500;
      return res.status(code).json({ code, message:code === 500 ? '服务器内部错误' : error.message });
    }
  };
}
module.exports = { service, handler };
