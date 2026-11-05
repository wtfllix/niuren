// SPDX-License-Identifier: AGPL-3.0-or-later
import {cp,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
export async function applyImages(source) {
  const back=path.join(source,'express-project'),front=path.join(source,'vue3-project/src');
  async function edit(base,file,fn){
    const full=path.join(base,file);let text=await readFile(full,'utf8');
    fn((before,after)=>{
      if(!text.includes(before))throw Error('Image patch mismatch: '+file+': '+before.slice(0,60));
      text=text.replace(before,after);
    },()=>text,value=>{text=value;});
    await writeFile(full,text);
  }
  await cp(path.join(here,'image-processing.cjs'),path.join(back,'image-processing.cjs'));
  const deps=JSON.parse(await readFile(path.join(here,'image-dependencies.json'),'utf8'));
  const pkg=JSON.parse(await readFile(path.join(back,'package.json'),'utf8'));
  const lock=JSON.parse(await readFile(path.join(back,'package-lock.json'),'utf8'));
  pkg.dependencies.sharp=deps.version;lock.packages[''].dependencies.sharp=deps.version;
  for(const [key,value] of Object.entries(deps.packages)) {
    if(lock.packages[key] && lock.packages[key].version!==value.version)throw Error('Community image dependency conflict: '+key);
    lock.packages[key]=value;
  }
  await writeFile(path.join(back,'package.json'),JSON.stringify(pkg,null,2)+'\n');
  await writeFile(path.join(back,'package-lock.json'),JSON.stringify(lock,null,2)+'\n');
  await edit(back,'routes/upload.js',replace=>{
    replace("req.file.mimetype, require('../publication.cjs').actorFromRequest(req, req.user.type === 'admin' ? 'admin' : 'user')", "req.file.mimetype, require('../publication.cjs').actorFromRequest(req, req.user.type === 'admin' ? 'admin' : 'user'), req.body.purpose || 'post'");
    replace('size: req.file.size,','size: result.size,');
    replace('size: file.size,','size: result.size,');
  });
  await edit(front,'api/upload.js',(replace,get,set)=>{
    const start=get().indexOf('// 压缩图片函数'),end=get().indexOf('export async function uploadImage');
    if(start<0||end<0)throw Error('Image upload compression anchors changed');
    set(get().slice(0,start)+get().slice(end));
    replace('const compressedFile = await compressImage(file)','const compressedFile = file // Server owns normalization; preserve input detail.');
    // append the purpose before the file so the server parser has it regardless of field order.
    replace('    const formData = new FormData()','    const formData = new FormData()\n    formData.append(\'purpose\', options.purpose || \'post\')');
    replace("    const filename = options.filename || 'avatar.png'", "    formData.append('purpose', 'avatar')\n    const filename = options.filename || 'avatar.webp'");
    replace('// 压缩图片\n', '// 图片由服务端统一处理\n');
    replace('size: file.size },', 'size: result.data.size },');
    replace('size: blob.size },', 'size: result.data.size },');
  });
  await edit(front,'components/MultiImageUpload.vue',(replace,get,set)=>{
    replace('const compressedFile = await compressImage(file)','const compressedFile = file // Preserve input for server-side normalization.');
    replace('// 为每个文件创建预览（先压缩再预览）', '// 使用输入文件创建本地预览');
    replace('      // 先压缩图片', '      // 服务端负责图片规范化');
    replace('• 支持 JPG、PNG、GIF 格式', '• 支持 JPG、PNG、GIF、WebP 格式');
    replace('• 单张图片不超过5MB', '• 单张图片不超过 {{ formatFileSize(apiConfig.upload.image.maxFileSize) }}；GIF 不超过 5 MiB');
    const start=get().indexOf('// 压缩图片\nconst compressImage'),end=get().indexOf('const uploadAllImages',start);
    if(start<0||end<0)throw Error('Post image compression anchors changed');
    set(get().slice(0,start)+get().slice(end));
  });
  await edit(front,'api/index.js',replace=>{
    replace('  uploadImage(file) {','  uploadImage(file, purpose = \'post\') {');
    replace("    formData.append('file', file)","    formData.append('purpose', purpose)\n    formData.append('file', file)");
  });
  await edit(front,'components/modals/NiurenProfileSetup.vue',replace=>{
    replace('uploadApi.uploadImage(selectedFile.value)',"uploadApi.uploadImage(selectedFile.value, 'avatar')");
    replace('可先用默认头像，图片不超过 10 MB', '支持静态头像，图片不超过 10 MB');
  });
  await edit(front,'views/user/components/CropModal.vue',replace=>{
    replace('width: 200,','width: 512,');replace('height: 200,','height: 512,');
    replace("}, 'image/jpeg', 0.9)","}, 'image/png')");
  });
  await edit(front,'utils/imageUtils.js',replace=>{
    replace("  if (!url || typeof url !== 'string' || !supportsThumbnail(url)) {", `  if (url && typeof url === 'string' && width <= 480) {
    try {
      const local = new URL(url, window.location.origin)
      // Stable media routes also support an independently configured media origin.
      if (['https:', 'http:'].includes(local.protocol) && /^\\/api\\/files\\/images\\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,179}$/.test(local.pathname)) {
        local.searchParams.set('variant','thumbnail')
        return url.startsWith('/') ? local.pathname + local.search : local.href
      }
    } catch { /* External/non-file URLs retain their existing behavior. */ }
  }
  if (!url || typeof url !== 'string' || !supportsThumbnail(url)) {`);
  });
  await edit(front,'views/admin/bots/bot-api.js',replace=>{
    replace('uploadBotImage(file)',"uploadBotImage(file, purpose = 'post')");
    replace("const form=new FormData();form.append('file',file)","const form=new FormData();form.append('purpose',purpose);form.append('file',file)");
  });
  await edit(front,'views/admin/bots/BotAccounts.vue',replace=>{
    replace('uploadBotImage(event.target.files[0])',"uploadBotImage(event.target.files[0], 'avatar')");
  });
}
