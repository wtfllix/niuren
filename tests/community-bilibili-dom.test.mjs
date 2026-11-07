// @vitest-environment jsdom
import {describe,it,expect} from 'vitest';
import {videoSegments} from '../deploy/community/bilibili-links.js';

const bvids=Array.from({length:18},(_,index)=>`BV1B7411m7L${index.toString(36).toUpperCase()}`);
const videoUrl=id=>`https://www.bilibili.com/video/${id}/`;

describe('community Bilibili card segmentation',()=>{
  it('converts every valid link in a roundup instead of stopping after three',()=>{
    const content=bvids.map((id,index)=>`第 ${index+1} 条 ${videoUrl(id)}`).join('\n');
    const segments=videoSegments(content);
    expect(segments.filter(segment=>segment.url).map(segment=>segment.url)).toEqual(bvids.map(videoUrl));
    const html=segments.filter(segment=>segment.html).map(segment=>segment.html).join('');
    expect(html).toContain('第 1 条');
    expect(html).toContain('第 18 条');
    expect(html).not.toContain('bilibili.com/video/');
  });

  it('keeps anchor links, deceptive hosts and surrounding HTML untouched',()=>{
    const segments=videoSegments(`<p>先看 <a href="${videoUrl(bvids[0])}">已有视频</a>，再看 ${videoUrl(bvids[1])}。</p>
      <img src="${videoUrl(bvids[2])}" alt="不是链接"> https://bilibili.com.evil.test/video/${bvids[3]}/`);
    expect(segments.filter(segment=>segment.url).map(segment=>segment.url)).toEqual([videoUrl(bvids[1])]);
    const html=segments.filter(segment=>segment.html).map(segment=>segment.html).join('');
    expect(html).toContain('已有视频');
    expect(html).toContain('bilibili.com.evil.test');
    expect(html).toContain(`src="${videoUrl(bvids[2])}"`);
  });
});
