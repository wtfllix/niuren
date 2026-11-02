import {describe,it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
import {videoInput,hasVideoLink} from '../deploy/community/bilibili-links.js';
const require=createRequire(import.meta.url);
const {parseVideo,createVideoService}=require('../deploy/community/bilibili.cjs');
const bvid='BV1B7411m7LV', url=`https://www.bilibili.com/video/${bvid}/`;
const metadata=(overrides={})=>new Response(JSON.stringify({code:0,data:{bvid,title:'视频标题',pic:'http://i0.hdslb.com/bfs/archive/cover.jpg',owner:{name:'UP 主'},...overrides}}));

describe('community Bilibili cards',()=>{
  it('normalizes BV ids, tracking URLs and multiple parts consistently',()=>{
    expect(videoInput(bvid)).toBe(url);
    const tracked=url+'?p=2&share_source=copy';
    expect(videoInput(tracked)).toBe(url+'?p=2');
    expect(parseVideo(tracked)).toEqual({bvid,page:2});
    expect(hasVideoLink('原文\n'+url+'。')).toBe(true);
    expect(hasVideoLink('<a href="https://evil.test/">链接</a>')).toBe(false);
  });
  for(const input of ['javascript:alert(1)','https://bilibili.com.evil.test/video/'+bvid,'https://user@www.bilibili.com/video/'+bvid,'https://www.bilibili.com:444/video/'+bvid,'https://b23.tv/abc/def','http://127.0.0.1/video/'+bvid,url+'?p=-1',url+'?p=1.2','https://live.bilibili.com/123','https://www.bilibili.com/video/av123']){
    it('rejects unsupported or unsafe input: '+input,()=>{
      expect(()=>parseVideo(input)).toThrow(); expect(videoInput(input)).toBeNull();
    });
  }
  it('fetches only the fixed metadata endpoint and caches/coalesces requests',async()=>{
    const fetchImpl=vi.fn(async()=>metadata());
    const service=createVideoService({fetchImpl});
    const [a,b]=await Promise.all([service.get(bvid),service.get(url)]);
    expect(a).toEqual(b); expect(a).toMatchObject({url,title:'视频标题',cover:'https://i0.hdslb.com/bfs/archive/cover.jpg'});
    await service.get(url+'?share_source=copy');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.bilibili.com/x/web-interface/view?bvid='+bvid);
    expect(fetchImpl.mock.calls[0][1].redirect).toBe('manual');
  });
  it('follows a validated B23 redirect and preserves the selected part',async()=>{
    const fetchImpl=vi.fn().mockResolvedValueOnce(new Response(null,{status:302,headers:{location:url+'?p=2&tracking=removed'}})).mockResolvedValueOnce(metadata());
    expect(await createVideoService({fetchImpl}).get('https://b23.tv/abc')).toMatchObject({page:2,url:url+'?p=2'});
    expect(fetchImpl.mock.calls.map(c=>c[0])).toEqual(['https://b23.tv/abc','https://api.bilibili.com/x/web-interface/view?bvid='+bvid]);
  });
  it('blocks redirect SSRF before issuing the next request',async()=>{
    const fetchImpl=vi.fn(async()=>new Response(null,{status:302,headers:{location:'http://169.254.169.254/latest/meta-data/'}}));
    await expect(createVideoService({fetchImpl}).get('https://b23.tv/abc')).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('drops untrusted cover hosts and preserves titles as data',async()=>{
    const fetchImpl=vi.fn(async()=>metadata({pic:'https://evil.test/image',title:'<img src=x onerror=alert(1)>'}));
    expect(await createVideoService({fetchImpl}).get(bvid)).toMatchObject({cover:'',title:'<img src=x onerror=alert(1)>'});
  });
  it('rejects mismatched IDs and oversized upstream responses',async()=>{
    await expect(createVideoService({fetchImpl:async()=>metadata({bvid:'BV1111111111'})}).get(bvid)).rejects.toThrow();
    await expect(createVideoService({fetchImpl:async()=>new Response('x'.repeat(512*1024+1))}).get(bvid)).rejects.toThrow('视频信息过大');
  });
  it('expires cached metadata',async()=>{
    let now=0; const fetchImpl=vi.fn(async()=>metadata());
    const service=createVideoService({fetchImpl,now:()=>now});
    await service.get(bvid); now=16*60*1000; await service.get(bvid);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
