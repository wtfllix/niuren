// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile, writeFile, cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));

export async function applyModeration(source) {
  const back = path.join(source, 'express-project');
  const front = path.join(source, 'vue3-project');
  async function edit(file, before, after) {
    const original = await readFile(file, 'utf8');
    if (!original.includes(before)) throw new Error('Moderation patch mismatch: ' + path.basename(file));
    await writeFile(file, original.replace(before, after));
  }
  for (const [from, to] of [['moderation.cjs', 'niuren-moderation.cjs'], ['moderation-client.cjs', 'moderation-client.cjs'], ['moderation-runtime.cjs', 'niuren-moderation-runtime.cjs']]) {
    await cp(path.join(here, from), path.join(back, to));
  }
  await edit(path.join(back, 'app.js'), '  startSensitiveWordCheckService();', "  startSensitiveWordCheckService();\n  require('./niuren-moderation-runtime.cjs').start();");
  const postFile = path.join(back, 'routes/posts.js');
  let posts = await readFile(postFile, 'utf8');
  posts = "const moderation = require('../niuren-moderation-runtime.cjs');\n" + posts;
  // Upstream writes the post and its child rows with separate autocommit statements.
  // Make the whole submission atomic, including queueing. Lock updates before any child changes.
  for (const [marker, ending, update] of [
    ["router.post('/', authenticateToken, async (req, res) => {", '// 搜索笔记', false],
    ["router.put('/:id', authenticateToken, async (req, res) => {", '// 删除笔记', true]
  ]) {
    const start = posts.indexOf(marker), end = posts.indexOf(ending, start);
    if (start < 0 || end < 0) throw new Error('Post transaction anchor mismatch');
    let segment = posts.slice(start, end);
    segment = segment.replace('  try {', '  let db;\n  let committed = false;\n  try {\n    db = await pool.getConnection();\n    await db.beginTransaction();');
    segment = segment.replaceAll('pool.execute(', 'db.execute(');
    if (update) segment = segment.replace('SELECT user_id, type FROM posts WHERE id = ?', 'SELECT user_id, type FROM posts WHERE id = ? FOR UPDATE');
    const responseAnchor = "    res.json({\n      code: RESPONSE_CODES.SUCCESS,";
    if (!segment.includes(responseAnchor)) throw new Error('Post response anchor mismatch');
    segment = segment.replace(responseAnchor, '    await moderation.enqueue(db, postId);\n    await db.commit();\n    committed = true;\n' + responseAnchor);
    const finalAnchor = '\n  }\n});';
    const finalIndex = segment.lastIndexOf(finalAnchor);
    if (finalIndex < 0) throw new Error('Post finalizer anchor mismatch');
    segment = segment.slice(0, finalIndex) + '\n  } finally {\n    if (db) { try { if (!committed) await db.rollback(); } catch { /* Failed connection is released below. */ } finally { db.release(); } }\n  }\n});' + segment.slice(finalIndex + finalAnchor.length);
    posts = posts.slice(0, start) + segment + posts.slice(end);
  }
  await writeFile(postFile, posts);
  const adminFile = path.join(back, 'routes/admin.js');
  let admin = await readFile(adminFile, 'utf8');
  const approveStart = admin.indexOf("router.put('/posts-audit/:id/approve'");
  const rejectStart = admin.indexOf("router.put('/posts-audit/:id/reject'", approveStart);
  if (approveStart < 0 || rejectStart < 0) throw new Error('Admin approve anchor mismatch');
  admin = admin.slice(0, approveStart) + `router.put('/posts-audit/:id/approve', adminAuth, async (req, res) => {
  try {
    const result = await moderation.approve(req.params.id, req.user.adminId);
    return res.status(result.code).json(result);
  } catch { return res.status(503).json({ code: 503, message: '审核暂未完成，请重试' }); }
})

// 拒绝发布
` + admin.slice(rejectStart);
  const mount = `const moderation = require('../niuren-moderation-runtime.cjs')
router.get('/niuren-moderation/:id', adminAuth, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try { res.json({ code: 200, data: await moderation.summary(req.params.id) }) }
  catch { res.status(503).json({ code: 503, message: '暂时无法读取机审结果' }) }
})
// An authenticated human action takes ownership before the upstream edit/rejection starts.
router.use(['/posts/:id', '/posts-audit/:id/reject'], (req, res, next) => {
  if (!['PUT', 'DELETE'].includes(req.method)) return next()
  adminAuth(req, res, async () => {
    try { await moderation.cancel(req.params.id); next() }
    catch { res.status(503).json({ code: 503, message: '暂时无法接手审核，请重试' }) }
  })
})
`;
  admin = admin.replace("const { findSensitiveWords } = require('../scripts/local-sensitive-word-check')", "const { findSensitiveWords } = require('../scripts/local-sensitive-word-check')\n" + mount);
  await writeFile(adminFile, admin);
  await edit(path.join(back, 'scripts/local-sensitive-word-check.js'), 'async function isApprovedByAdmin(connection, type, targetId) {', `async function isApprovedByAdmin(connection, type, targetId) {
  if (type === 3) {
    const current = await require('../niuren-moderation-runtime.cjs').isCurrentApproved(connection, targetId)
    if (current !== null) return current
  }`);
  await cp(path.join(here, 'ModerationStatus.vue'), path.join(front, 'src/views/admin/components/NiurenModerationStatus.vue'));
  const ui = path.join(front, 'src/views/admin/PostAudit.vue');
  await edit(ui, "import { computed, ref } from 'vue'", "import { computed, ref } from 'vue'\nimport NiurenModerationStatus from './components/NiurenModerationStatus.vue'");
  await edit(ui, '    <template #cell-preview="{ item }">', '    <template #cell-machine="{ item }"><NiurenModerationStatus :post-id="item.id" /></template>\n    <template #cell-preview="{ item }">');
  await edit(ui, "  { key: 'diagnosis',", "  { key: 'machine', label: '图文机审', type: 'slot', sortable: false },\n  { key: 'diagnosis',");
  await edit(ui, '<span v-else class="diagnosis-ok">非违规</span>', '<span v-else class="diagnosis-ok">未命中本地词库</span>');
}
