import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { feedHistory, rememberFeed, feedImpression } from '../deploy/community/recommendation-client.js';
const require = createRequire(import.meta.url);
const { rank, heat, history, createFeed } = require('../deploy/community/recommendation.cjs');
const now = Date.parse('2026-11-06T12:00:00Z');
const posts = Array.from({length:73},(_,i)=>({id:i+1,user_id:i%5+1,created_at:new Date(now-i*3600000),view_count:i*10,like_count:i%4,collect_count:0,comment_count:0}));
const db = items => ({execute:vi.fn(async()=>[items])});
describe('small community recommendation',()=>{
  it.each([0,1,10,73,99])('keeps the entire inventory (%i), without duplicates',size=>{
    const items=posts.slice(0,size), ids=rank(items,{seed:'test',now});
    expect(new Set(ids).size).toBe(items.length);
    expect([...ids].sort()).toEqual(items.map(p=>String(p.id)).sort());
  });
  it('prioritizes unseen, then impressions, then reads while allowing revisits',()=>{
    const ids=rank(posts,{read:new Set(['1','2']),shown:new Set(['3','4']),seed:'test',now});
    expect(new Set(ids.slice(-2))).toEqual(new Set(['1','2']));
    expect(new Set(ids.slice(-4,-2))).toEqual(new Set(['3','4']));
    expect(rank(posts,{read:new Set(posts.map(p=>String(p.id))),now})).toHaveLength(73);
  });
  it('mixes recent, hot and exploration; remains reproducible within a seed',()=>{
    const a=rank(posts,{seed:'a',now});
    expect(a[0]).toBe('1');
    expect(a).toEqual(rank(posts,{seed:'a',now}));
    expect(a).not.toEqual(rank(posts,{seed:'b',now}));
    expect(a.slice(1).some((id,i)=>posts[Number(id)-1].user_id===posts[Number(a[i])-1].user_id)).toBe(false);
    expect(heat({...posts[0],view_count:100},now)).toBeGreaterThan(heat({...posts[0],view_count:100,created_at:new Date(now-30*86400000)},now));
  });
  it('rotates away from the twelve most recent impressions even after the pool was shown',()=>{
    const items=posts.slice(0,25), shown=new Set(items.map(p=>String(p.id)));
    const ids=rank(items,{shown,seed:'test',now});
    expect(ids.slice(0,12).every(id=>Number(id)>12)).toBe(true);
  });
  it('records actual card visibility and cleans up its observer',()=>{
    let value='{}',notify;const disconnect=vi.fn(),observe=vi.fn();
    vi.stubGlobal('localStorage',{getItem:()=>value,setItem:(_,next)=>{value=next;}});
    vi.stubGlobal('IntersectionObserver',class {constructor(callback){notify=callback;} disconnect=disconnect; observe=observe;});
    const el={};feedImpression.mounted(el,{value:9});expect(observe).toHaveBeenCalledWith(el);
    notify([{isIntersecting:false,intersectionRatio:0}]);expect(feedHistory().shown).toBe('');
    notify([{isIntersecting:true,intersectionRatio:0.6}]);expect(feedHistory().shown).toBe('9');expect(disconnect).toHaveBeenCalled();
    feedImpression.updated(el,{value:null,oldValue:9});
    feedImpression.updated(el,{value:10,oldValue:null});
    notify([{isIntersecting:true,intersectionRatio:1}]);expect(feedHistory().shown.split(',')).toContain('10');
    disconnect.mockClear();feedImpression.unmounted(el);expect(disconnect).toHaveBeenCalledTimes(1);vi.unstubAllGlobals();
  });
  it('freezes pagination across new posts and heat changes, and binds type and size',async()=>{
    const pool=db([...posts]),feed=createFeed({now:()=>now});
    const first=await feed.page(pool,{limit:12});
    pool.execute.mockResolvedValueOnce([[...posts].reverse()]);
    const ids=[...first.ids];
    for(let page=2;page<=7;page++) ids.push(...(await feed.page(pool,{limit:12,page,feed:first.token})).ids);
    expect(ids).toHaveLength(73); expect(new Set(ids).size).toBe(73);
    expect(pool.execute).toHaveBeenCalledTimes(1);
    await expect(feed.page(pool,{limit:20,feed:first.token})).rejects.toMatchObject({status:409});
    await expect(feed.page(pool,{limit:12,type:1,feed:first.token})).rejects.toMatchObject({status:409});
  });
  it('bounds sessions, expires them, and rejects malformed requests',async()=>{
    let time=now; const feed=createFeed({now:()=>time,maxSessions:1}),pool=db(posts);
    const first=await feed.page(pool,{}); await feed.page(pool,{});
    await expect(feed.page(pool,{feed:first.token})).rejects.toMatchObject({status:409});
    const next=await feed.page(pool,{type:1});
    expect(pool.execute.mock.lastCall).toEqual([expect.stringContaining('status = 0 AND type = ?'),[1]]);
    time+=31*60000;
    await expect(feed.page(pool,{feed:next.token,type:1})).rejects.toMatchObject({status:409});
    for(const query of [{page:-1},{page:1.1},{limit:999},{type:3},{page:2}]) await expect(feed.page(pool,query)).rejects.toHaveProperty('status');
    expect(history('1,2,2,bad,-1,3 OR 1=1')).toEqual(new Set(['1','2']));
    expect(history(Array.from({length:500},(_,i)=>i+1).join(','))).toHaveProperty('size',300);
  });
  it('uses bounded expiring browser history and tolerates blocked/corrupt storage',()=>{
    let value='broken';
    vi.stubGlobal('localStorage',{getItem:()=>value,setItem:(_,next)=>{value=next;}});
    expect(feedHistory()).toEqual({read:'',shown:''});
    rememberFeed(1,'read'); rememberFeed(2);
    expect(feedHistory()).toEqual({read:'1',shown:'2'});
    value=JSON.stringify({read:{1:Date.now()-8*86400000},shown:{2:Date.now()-31*60000}});
    expect(feedHistory()).toEqual({read:'',shown:''});
    vi.stubGlobal('localStorage',{getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}});
    expect(()=>rememberFeed(1)).not.toThrow();
    vi.unstubAllGlobals();
  });
});
