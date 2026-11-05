// Generated-source integration contracts without a server or production database.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import vm from 'node:vm';
const started=Date.now(),root=new URL('../',import.meta.url),source=new URL('.local/community/source/',root);
const read=file=>readFile(new URL(file,source),'utf8');
const require=createRequire(import.meta.url);
const deps=JSON.parse(await readFile(new URL('deploy/community/image-dependencies.json',root),'utf8'));
const pkg=JSON.parse(await read('express-project/package.json')),lock=JSON.parse(await read('express-project/package-lock.json'));
assert.equal(pkg.dependencies.sharp,deps.version);assert.equal(lock.packages[''].dependencies.sharp,deps.version);
for(const [key,entry] of Object.entries(deps.packages)){assert.equal(lock.packages[key].integrity,entry.integrity);assert.equal(lock.packages[key].version,entry.version);}
assert.equal(await read('express-project/niuren-media.cjs'),await readFile(new URL('deploy/community/media.cjs',root),'utf8'));
assert.equal(await read('express-project/image-processing.cjs'),await readFile(new URL('deploy/community/image-processing.cjs',root),'utf8'));
// Real generated upload routes must forward avatar intent and return processed byte size.
const routes={},actor={kind:'user',id:'7'};let uploadArgs;
const router={post:(url,...handlers)=>{routes[url]=handlers.at(-1);},use:()=>{}};
const multer=()=>({single:()=>()=>{},array:()=>()=>{},fields:()=>()=>{}});multer.memoryStorage=()=>({});multer.MulterError=class extends Error {};
vm.runInNewContext(await read('express-project/routes/upload.js'),{module:{exports:{}},console,require:name=>{
  if(name==='express')return {Router:()=>router};if(name==='multer')return multer;
  if(name.includes('constants'))return {HTTP_STATUS:{BAD_REQUEST:400,INTERNAL_SERVER_ERROR:500},RESPONSE_CODES:{SUCCESS:200}};
  if(name.includes('uploadHelper'))return {uploadFile:async(...args)=>{uploadArgs=args;return {success:true,url:'/api/files/images/normalized.webp',size:123};}};
  if(name.includes('fileHelpers'))return {parseSize:()=>10*1024*1024};
  if(name.includes('config/config'))return {upload:{image:{maxSize:'10MB'},video:{maxSize:'30MB'}}};
  if(name.includes('publication'))return {actorFromRequest:()=>actor};return {};
}});
let payload;const res={status(){return this;},json(value){payload=value;return this;}};
const request={user:{id:7},file:{buffer:Buffer.from('fixture'),originalname:'avatar.png',mimetype:'image/png',size:999},body:{purpose:'avatar'}};
await routes['/single'](request,res);assert.equal(uploadArgs[4],'avatar');assert.equal(uploadArgs[3],actor);assert.equal(payload.data.size,123);
await routes['/single']({...request,body:{}},res);assert.equal(uploadArgs[4],'post');
// Test actual frontend upload functions: original bytes travel once; avatar intent is explicit.
const uploadCode=(await read('vue3-project/src/api/upload.js')).replace(/^import .*$/gm,'').replace(/export (async )?function/g,'$1function').replace(/export default[\s\S]*$/,'');
let form;const api={};
vm.runInNewContext(uploadCode+'\nObject.assign(api,{uploadImage,uploadCroppedImage});',{
  api,File,FormData,console,apiConfig:{upload:{image:{maxFileSize:10*1024*1024}}},
  request:{post:async(_path,body)=>{form=body;return {success:true,data:{url:'/api/files/images/result.webp',size:123}};}}
});
const file=new File(['original bytes'],'photo.png',{type:'image/png'});
assert.equal((await api.uploadImage(file)).data.size,123);assert.equal(form.get('purpose'),'post');assert.equal(await form.get('file').text(),'original bytes');
assert.equal((await api.uploadCroppedImage(file)).data.size,123);assert.equal(form.get('purpose'),'avatar');
assert((await read('vue3-project/src/components/modals/NiurenProfileSetup.vue')).includes("uploadApi.uploadImage(selectedFile.value, 'avatar')"));
// Thumbnail selection: stable local/media-origin paths get the derivative; detail URLs remain full size.
const utils=await read('vue3-project/src/utils/imageUtils.js');
const smallCode=utils.slice(utils.indexOf('const THUMBNAIL_HOSTS'),utils.indexOf('const DEFAULT_AVATARS'))
  .replace('import.meta.env.VITE_OSS_IMAGE_HOSTS',"''").replace(/export function/g,'function');
const thumb={};vm.runInNewContext(smallCode+'\nthumb.get=getThumbnailUrl;',{URL,window:{location:{origin:'https://xns.niu123.net'}},thumb});
for(const url of ['/api/files/images/example.webp','https://media.niu123.net/api/files/images/example.webp']){
  assert.equal(thumb.get(url,480),url+'?variant=thumbnail');assert.equal(thumb.get(url,1280),url);
}
assert.equal(thumb.get('https://external.example/photo.png',480),'https://external.example/photo.png');
assert(thumb.get('https://bucket.oss-cn-hongkong.aliyuncs.com/photo.png',480).includes('x-oss-process='));
// The processor actually shipped with generated backend must load with the installed native binding.
const generatedRequire=createRequire(new URL('express-project/package.json',source));
const {processImage}=generatedRequire('./image-processing.cjs');
const sharp=require('sharp'),input=await sharp({create:{width:100,height:80,channels:3,background:'#65785a'}}).png().toBuffer();
const result=await processImage(input,'avatar');assert.equal((await sharp(result.data).metadata()).width,512);
console.log(JSON.stringify({scope:'generated image upload and display contracts',checks:8,wallMs:Date.now()-started,retries:0}));
