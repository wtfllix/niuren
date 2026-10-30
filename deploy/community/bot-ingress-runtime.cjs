// SPDX-License-Identifier: AGPL-3.0-or-later
// Private-network-first HTTPS ingress for n8n. Draft creation only.
const {randomUUID} = require('node:crypto');
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const {pool} = require('./config/config');
const {createIngress} = require('./niuren-bot-ingress.cjs');
const bots = require('./niuren-bots-runtime.cjs').service;
const moderation = require('./niuren-moderation-runtime.cjs');
const media = require('./niuren-media.cjs').store();

const ingress = createIngress({pool,bots});
const router = express.Router();
const upload = multer({
  storage:multer.memoryStorage(),
  limits:{fileSize:Number(process.env.COMMUNITY_BOT_API_MAX_IMAGE_BYTES||10*1024*1024)},
  fileFilter:(_req,file,callback)=>callback(file.mimetype.startsWith('image/')?null:new Error('只允许图片'),file.mimetype.startsWith('image/'))
});

function limit(field,max){const value=Number(process.env[field]||max);return Number.isInteger(value)&&value>0?value:max;}
const ipLimiter=rateLimit({windowMs:60000,max:limit('COMMUNITY_BOT_API_IP_LIMIT',120),standardHeaders:true,legacyHeaders:false});
const workflowLimiter=rateLimit({windowMs:60000,max:limit('COMMUNITY_BOT_API_WORKFLOW_LIMIT',60),
  standardHeaders:true,legacyHeaders:false,keyGenerator:req=>'workflow:'+req.botWorkflow.id});

function log(event,req,code=null,fields={}){
  const record={time:new Date().toISOString(),event,path:req.path,code,source_ip:req.ip||null,
    workflow_id:req.botWorkflow?.workflow_id||null,workflow_id_prefix:req.botWorkflow?.secret_prefix||null,...fields};
  process.stdout.write(JSON.stringify(record)+'\n');
}
function replyError(res,error){
  const code=[400,401,403,409,413,423,429,503].includes(error.code)?error.code:500;
  res.status(code).json({code,message:code===500?'请求处理失败，请稍后重试':error.message});
}
async function authenticate(req,res,next){
  try{
    const authorization=req.get('authorization')||'';
    const match=/^Bearer (n8n_[A-Za-z0-9_-]+)$/.exec(authorization);
    const timestamp=Number(req.get('x-niuren-timestamp'));
    const nonce=req.get('x-niuren-nonce')||'';
    if(!match||!Number.isInteger(timestamp)||Math.abs(Date.now()/1000-timestamp)>300||!/^[A-Za-z0-9_.:-]{16,64}$/.test(nonce)){
      log('bot.api.rejected',req,401,{reason:'AUTH_OR_REPLAY_HEADERS'});return res.status(401).json({code:401,message:'凭据或请求时间戳无效'});
    }
    const workflow=await ingress.authenticate(match[1]);
    if(!workflow){log('bot.api.rejected',req,401,{reason:'INVALID_CREDENTIAL'});return res.status(401).json({code:401,message:'凭据无效或已撤销'});}
    req.botWorkflow=workflow;req.ingressNonce=nonce;
    next();
  }catch(error){
    log('bot.api.rejected',req,503,{reason:'AUTH_UNAVAILABLE'});res.status(503).json({code:503,message:'暂时无法验证凭据'});
  }
}
function metadata(req){return {sourceIp:req.ip||null,userAgent:req.get('user-agent')||null};}

router.use(ipLimiter);
router.post('/bot-content',authenticate,workflowLimiter,express.json({limit:process.env.COMMUNITY_BOT_API_MAX_BODY||'128kb'}),async(req,res)=>{
  try{
    const result=await ingress.createDraft(req.botWorkflow,req.body,{nonce:req.ingressNonce,...metadata(req)});
    log('bot.api.draft',req,result.status==='created'?201:200,{external_id:result.external_id,draft_id:result.draft_id,result:result.status});
    res.status(result.status==='created'?201:200).json({code:result.status==='created'?201:200,message:result.status==='created'?'草稿已创建':'已返回原草稿',data:result});
  }catch(error){log('bot.api.rejected',req,error.code||500,{reason:error.code||'INTERNAL'});replyError(res,error);}
});
router.post('/bot-media',authenticate,workflowLimiter,upload.single('file'),async(req,res)=>{
  let uploaded=null;
  try{
    if(!req.file)return res.status(400).json({code:400,message:'没有上传图片'});
    const botId=req.body.bot_id;
    if(String(botId)!==String(req.botWorkflow.bot_id)){
      log('bot.api.rejected',req,403,{reason:'BOT_MISMATCH'});return res.status(403).json({code:403,message:'Workflow 不能使用该机器人'});
    }
    const workflow=await ingress.mediaContext(req.botWorkflow,botId,req.ingressNonce);
    uploaded=await media.upload(req.file.buffer,req.file.originalname,req.file.mimetype,{kind:'admin',id:String(workflow.created_by)});
    if(!uploaded.success)return res.status(400).json({code:400,message:uploaded.message||'图片保存失败'});
    const revision='external-media-'+randomUUID();
    const safety=await moderation.checkDraft({title:'外部图片安全检测',content:'外部图片安全检测',category_id:1,images:[uploaded.url],imageDescriptions:{},tags:[]},String(workflow.user_id),revision);
    if(safety.result.reason!=='clean'){
      await media.retire(media.pathFromUrl(uploaded.url));
      const code=['provider_unavailable','safety_unavailable'].includes(safety.result.reason)?503:400;
      return res.status(code).json({code,message:code===503?'图片安全检测暂不可用':'图片未通过安全检测'});
    }
    try{await ingress.bindMedia(req.botWorkflow,botId,uploaded.mediaKey,{workflow_id:req.botWorkflow.workflow_id,operation:'media_upload',source_ip:req.ip||null});}
    catch(error){await media.retire(media.pathFromUrl(uploaded.url));throw error;}
    log('bot.api.media',req,201,{media_id:uploaded.mediaKey});
    res.status(201).json({code:201,message:'图片已上传并授权',data:{media_id:uploaded.mediaKey,url:uploaded.url}});
  }catch(error){
    if(uploaded?.success)await media.retire(media.pathFromUrl(uploaded.url)).catch(()=>{});
    log('bot.api.rejected',req,error.code||500,{reason:error.code||'MEDIA_FAILED'});replyError(res,error);
  }
});
router.use((error,req,res,next)=>{
  if(error instanceof multer.MulterError||error.message==='只允许图片')return res.status(400).json({code:400,message:'图片上传无效'});
  if(error.type==='entity.too.large')return res.status(413).json({code:413,message:'请求体超过大小限制'});
  return next(error);
});

module.exports={router,service:ingress};
