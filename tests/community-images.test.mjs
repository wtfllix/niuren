import {describe,it,expect} from 'vitest';
import {createRequire} from 'node:module';
import sharp from 'sharp';
const require=createRequire(import.meta.url);
const {processImage}=require('../deploy/community/image-processing.cjs');
const image=(width=80,height=60)=>sharp({create:{width,height,channels:4,background:{r:40,g:100,b:160,alpha:0.5}}}).png().toBuffer();
async function animation(frames=2,width=2,height=2){
  const pixels=Buffer.alloc(width*height*frames*4);
  for(let frame=0;frame<frames;frame++)for(let pixel=frame*width*height*4;pixel<(frame+1)*width*height*4;pixel+=4){pixels[pixel]=frame%2?0:255;pixels[pixel+2]=frame%2?255:0;pixels[pixel+3]=255;}
  return sharp(pixels,{raw:{width,height:height*frames,channels:4,pageHeight:height}}).gif({delay:Array(frames).fill(100),loop:0}).toBuffer();
}
describe('community image normalization',()=>{
  it('resizes detail images and generates actual smaller thumbnails',async()=>{
    const input=await image(3000,1500),result=await processImage(input);
    expect(result).toMatchObject({mime:'image/webp',extension:'.webp'});
    expect(await sharp(result.data).metadata()).toMatchObject({width:1920,height:960,hasAlpha:true});
    expect(await sharp(result.thumbnail).metadata()).toMatchObject({width:480,height:240});
    expect(result.thumbnail.length).toBeLessThan(result.data.length);
    const rgba=await sharp(result.data).raw().toBuffer();expect(rgba[3]).toBeGreaterThan(120);expect(rgba[3]).toBeLessThan(136);
  });
  it('keeps small images at their existing size and accepts no arbitrary purpose',async()=>{
    const input=await image();
    expect(await sharp((await processImage(input)).data).metadata()).toMatchObject({width:80,height:60});
    await expect(processImage(input,'other')).rejects.toThrow('图片用途无效');
  });
  it('normalizes all supported static formats to a square 512px avatar',async()=>{
    for(const format of ['jpeg','png','webp','gif']){
      const input=await sharp({create:{width:900,height:600,channels:3,background:'#445566'}}).toFormat(format).toBuffer();
      const result=await processImage(input,'avatar');
      expect(await sharp(result.data).metadata()).toMatchObject({format:'webp',width:512,height:512});expect(result.thumbnail).toBeNull();
    }
  });
  it('applies EXIF orientation and removes EXIF/ICC metadata from stored static files',async()=>{
    const input=await sharp({create:{width:1600,height:800,channels:3,background:'#aa8855'}}).jpeg().withMetadata({orientation:6}).toBuffer();
    expect((await sharp(input).metadata()).exif).toBeTruthy();
    const result=await processImage(input),meta=await sharp(result.data).metadata();
    expect(meta).toMatchObject({width:800,height:1600});expect(meta.exif).toBeUndefined();expect(meta.icc).toBeUndefined();expect(meta.orientation).toBeUndefined();
  });
  it('preserves GIF frames and timing and rejects animated avatars',async()=>{
    const input=await animation();expect((await sharp(input,{animated:true}).metadata()).pages).toBe(2);
    const result=await processImage(input);expect(result.data).toEqual(input);expect(result.thumbnail).toBeNull();
    expect((await sharp(result.data,{animated:true}).metadata()).delay).toEqual([100,100]);
    await expect(processImage(input,'avatar')).rejects.toThrow('头像暂不支持动图');
  });
  it('rejects other animation formats instead of silently flattening them',async()=>{
    const input=await animation();
    const webp=await sharp(input,{animated:true}).webp().toBuffer();
    await expect(processImage(webp)).rejects.toThrow('动态图片请使用 GIF');
  });
  it('bounds animation bytes, frames and frame dimensions',async()=>{
    await expect(processImage(Buffer.concat([await animation(),Buffer.alloc(5*1024*1024)]))).rejects.toThrow('动图最多');
    await expect(processImage(await animation(101))).rejects.toThrow('动图最多');
    await expect(processImage(await animation(2,2049,1))).rejects.toThrow('动图最多');
  });
  it('rejects corrupt/truncated images and excessive dimensions before saving',async()=>{
    const input=await image();
    for(const invalid of [Buffer.from('not an image'),input.subarray(0,Math.floor(input.length/2))])await expect(processImage(invalid)).rejects.toThrow('无法解码');
    const oversized=Buffer.from(input);oversized.writeUInt32BE(1_000_000,16);
    await expect(processImage(oversized)).rejects.toThrow();
  });
  it('bounds concurrent image decoding and releases slots after failure',async()=>{
    const input=await image(900,600);
    const first=processImage(input),second=processImage(input);
    await expect(processImage(input)).rejects.toThrow('图片处理繁忙');
    await Promise.all([first,second]);
    await expect(processImage(Buffer.from('bad'))).rejects.toThrow();
    expect((await processImage(input)).data.length).toBeGreaterThan(0);
  });
});
