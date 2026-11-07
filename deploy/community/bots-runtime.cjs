// SPDX-License-Identifier: AGPL-3.0-or-later
const {pool}=require('./config/config');
const {botAuthority}=require('./niuren-bot-authority.cjs');
const {createBots}=require('./niuren-bots.cjs');
const service=createBots({pool,publication:require('./niuren-publication-runtime.cjs').service,
  moderation:require('./niuren-moderation-runtime.cjs'),authority:botAuthority});
const router=require('express').Router();
const {adminAuth}=require('./utils/uploadHelper');
const {verifyToken}=require('./utils/jwt');
function reply(fn) {
  return async(req,res)=>{res.set('Cache-Control','no-store');try{
    const actor={kind:'admin',id:String(req.user.adminId),token:req.token};
    res.json({code:200,data:await fn(actor,req),message:'操作成功'});
  }catch(error){const code=[400,401,403,404,409,423,429,503].includes(error.code)?error.code:500;
    res.status(code).json({code,message:code===500?'机器人操作失败，请检查后重试':error.message});}};
}
router.use(['/bots','/bot-drafts','/bot-settings','/bot-options','/bot-audit','/bot-media','/bot-workflows'],(req,res,next)=>{
  adminAuth(req,res,()=>{try{if(verifyToken(req.token).niu!==1)return res.status(403).json({code:403,message:'机器人管理仅支持主站管理员登录'});next()}catch{res.status(401).json({code:401,message:'管理会话无效'})}});
});
router.use('/bot-media',async(req,res,next)=>{
  try { await service.read({kind:'admin',id:String(req.user.adminId),token:req.token},'options');
    if(req.path==='/video')return res.status(400).json({code:400,message:'V1-B仅支持图文媒体'});next();
  }catch(error){res.status(error.code===403?403:503).json({code:error.code===403?403:503,message:'未获授权的机器人媒体上传'});}
},require('./routes/upload'));
router.get('/bot-options',reply((a)=>service.read(a,'options')));
router.get('/bots',reply((a,r)=>service.read(a,'accounts',null,r.query.page)));
router.post('/bots',reply((a,r)=>service.createAccount(a,r.body)));
router.put('/bots/:id',reply((a,r)=>service.updateAccount(a,r.params.id,r.body)));
router.post('/bots/:id/retire',reply((a,r)=>service.retire(a,r.params.id)));
router.get('/bots/:id/publications',reply((a,r)=>service.read(a,'publications',r.params.id,r.query.page)));
router.get('/bots/:id/workflows',reply((a,r)=>service.read(a,'workflows',r.params.id)));
router.post('/bots/:id/workflows',reply((a,r)=>service.createWorkflow(a,r.params.id,r.body)));
router.get('/bots/:id/external-requests',reply((a,r)=>service.read(a,'externalRequests',r.params.id)));
router.post('/bot-workflows/:id/rotate',reply((a,r)=>service.rotateWorkflow(a,r.params.id)));
router.post('/bot-workflows/:id/revoke',reply((a,r)=>service.revokeWorkflow(a,r.params.id)));
router.get('/bot-drafts',reply((a,r)=>service.read(a,'drafts',null,r.query.page)));
router.post('/bot-drafts',reply((a,r)=>service.saveDraft(a,r.body)));
router.get('/bot-drafts/:id',reply((a,r)=>service.read(a,'draft',r.params.id)));
router.put('/bot-drafts/:id',reply((a,r)=>service.saveDraft(a,r.body,r.params.id)));
router.post('/bot-drafts/:id/submit',reply((a,r)=>service.submit(a,r.params.id,r.body.revision_id)));
router.post('/bot-drafts/:id/approve',reply((a,r)=>service.review(a,r.params.id,r.body.revision_id,'approved',r.body.remark,r.body.manual_override)));
router.post('/bot-drafts/:id/reject',reply((a,r)=>service.review(a,r.params.id,r.body.revision_id,'rejected',r.body.remark)));
router.post('/bot-drafts/:id/publish',reply((a,r)=>service.publish(a,r.params.id,r.body.revision_id)));
router.post('/bot-drafts/:id/resume',reply((a,r)=>service.resume(a,r.params.id,r.body.revision_id)));
router.get('/bot-settings',reply((a)=>service.settings(a)));
router.put('/bot-settings',reply((a,r)=>service.settings(a,r.body)));
router.get('/bot-audit',reply((a,r)=>service.read(a,'audit',null,r.query.page)));
// Existing generic user/session editors must never mutate a bot identity or mint its session.
router.use(['/users','/sessions'],(req,res,next)=>{
  if(!['POST','PUT','DELETE'].includes(req.method))return next();
  adminAuth(req,res,async()=>{try{
    const isUsers=req.baseUrl.endsWith('/users');
    const pathId=decodeURIComponent(req.path.split('/')[1] || '');
    const targets=[pathId,...(Array.isArray(req.body?.ids)?req.body.ids:[])].filter(v=>v!==undefined&&v!==null&&v!=='');
    if(targets.some(v=>!/^\d{1,19}$/.test(String(v))))return res.status(400).json({code:400,message:'无效的账号或会话标识'});
    if(isUsers&&typeof req.body?.user_id==='string'&&req.body.user_id.startsWith('niu_bot_'))return res.status(403).json({code:403,message:'机器人账号命名空间已保留'});
    const values=isUsers?[...targets]:[req.body?.user_id].filter(v=>v!==undefined&&v!==null);
    if(values.some(v=>!/^\d{1,19}$/.test(String(v))))return res.status(400).json({code:400,message:'无效的账号标识'});
    if(!isUsers&&targets.length){const [sessions]=await pool.query('SELECT user_id FROM user_sessions WHERE id IN (?)',[targets]);values.push(...sessions.map(s=>s.user_id));}
    if(values.length){const [rows]=await pool.query('SELECT user_id FROM niuren_bot_accounts WHERE user_id IN (?)',[values]);if(rows.length)return res.status(403).json({code:403,message:'机器人身份只能通过机器人管理维护'})}
    next();
  }catch{res.status(503).json({code:503,message:'暂时无法校验机器人身份'})}});
});
module.exports={router,service};
