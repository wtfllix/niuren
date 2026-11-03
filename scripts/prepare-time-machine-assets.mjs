import sharp from 'sharp';
import {mkdir,writeFile} from 'node:fs/promises';
const source=process.argv[2];
if(!source) throw Error('Usage: node scripts/prepare-time-machine-assets.mjs <three-view.png>');
const output='public/images/time-machine';
await mkdir(output,{recursive:true});
const {data,info}=await sharp(source).ensureAlpha().raw().toBuffer({resolveWithObject:true});
// Inspected transparent gutters between the actual silhouettes, not equal thirds.
const regions=[['front',0,645],['back',645,1220],['fly',1220,info.width]];
const manifest=[];
for(const [view,left,right] of regions){
 const w=right-left,h=info.height,seen=new Uint8Array(w*h),keep=new Uint8Array(w*h);
 for(let start=0;start<w*h;start++){
  if(seen[start]||data[(Math.floor(start/w)*info.width+left+start%w)*4+3]<8)continue;
  const pixels=[start];seen[start]=1;
  for(let k=0;k<pixels.length;k++){
   const n=pixels[k],x=n%w,y=Math.floor(n/w);
   for(const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){
    if(nx<0||nx>=w||ny<0||ny>=h)continue;
    const i=ny*w+nx;
    if(!seen[i]&&data[(ny*info.width+left+nx)*4+3]>=8){seen[i]=1;pixels.push(i);}
   }
  }
  // Remove only detached pixel speckles; keep every substantial star/cloud/film.
  if(pixels.length>=18)for(const n of pixels)keep[n]=1;
 }
 const raw=Buffer.alloc(w*h*4);let x0=w,y0=h,x1=0,y1=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let retained=false;
  for(let dy=-1;dy<=1&&!retained;dy++)for(let dx=-1;dx<=1;dx++)if(x+dx>=0&&x+dx<w&&y+dy>=0&&y+dy<h&&keep[(y+dy)*w+x+dx])retained=true;
  if(!retained)continue;
  const from=(y*info.width+left+x)*4,to=(y*w+x)*4;
  data.copy(raw,to,from,from+4);
  if(raw[to+3]>8){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
 }
 // Keep a two-pixel antialias perimeter around the measured nontransparent bounds.
 x0=Math.max(0,x0-2);y0=Math.max(0,y0-2);x1=Math.min(w-1,x1+2);y1=Math.min(h-1,y1+2);
 const cropped=await sharp(raw,{raw:{width:w,height:h,channels:4}}).extract({left:x0,top:y0,width:x1-x0+1,height:y1-y0+1}).resize({width:880,height:880,fit:'inside'}).png().toBuffer();
 const m=await sharp(cropped).metadata();
 await sharp({create:{width:1024,height:1024,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).composite([{input:cropped,left:Math.round((1024-m.width)/2),top:Math.round((1024-m.height)/2)}]).webp({quality:88,alphaQuality:100,effort:6}).toFile(`${output}/time-machine-${view}.webp`);
 manifest.push({view,sourceBounds:{left:left+x0,top:y0,width:x1-x0+1,height:y1-y0+1},canvas:1024,subject:{width:m.width,height:m.height}});
}
await writeFile(`${output}/assets.json`,JSON.stringify({source:'复古时光奶牛车贴纸三视图.png',format:'webp',quality:88,alphaQuality:100,method:'Alpha silhouette crop; detached speckle cleanup; uniform contain; no generation, mirroring or repainting',views:manifest},null,2)+'\n');
console.log(manifest);
