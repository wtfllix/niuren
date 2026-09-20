import { describe, expect, it } from "vitest";
import { people, personSchema } from "@/lib/content";
import { homeMomentsConfig, homeMomentsSchema, resolveHomeMoments } from "@/lib/home-moments";
import { music, musicSchema } from "@/lib/music";
import { timelineEventSchema, timelineEvents } from "@/lib/timeline-events";
import { videoSchema, videos } from "@/lib/videos";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

describe("人物内容", () => {
  it("按首次出现时间排序", () => {
    const dates = people.map((person) => person.firstSeen);
    expect(dates).toEqual([...dates].sort());
  });

  it("人物和视频永久 ID 全局唯一", () => {
    const personIds = people.map((person) => person.id);
    const videoIds = videos.map((video) => video.id);
    expect(new Set(personIds).size).toBe(personIds.length);
    expect(new Set(videoIds).size).toBe(videoIds.length);
  });

  it("拒绝非 Bilibili 视频地址", () => {
    const valid = videos[0];
    const result = videoSchema.safeParse({
      ...valid,
      bilibiliUrl: "https://example.com/video/1",
    });
    expect(result.success).toBe(false);
  });

  it("人物只保存视频库引用", () => {
    const valid = people[0];
    const parsed = personSchema.parse(valid);
    expect(parsed.videoIds).toEqual(valid.videoIds);
    expect("videos" in parsed).toBe(false);
  });

  it("人物、行程和首页精选引用的视频都存在于全局库", () => {
    const ids = new Set(videos.map((video) => video.id));
    expect(people.every((person) => person.videoIds.every((id) => ids.has(id)))).toBe(true);
    expect(timelineEvents.every((event) => event.videoIds.every((id) => ids.has(id)))).toBe(true);
    expect(homeMomentsConfig.moments.every((moment) => ids.has(moment.videoId))).toBe(true);
  });

  it("拒绝不安全的社交链接协议", () => {
    const valid = people[0];
    const result = personSchema.safeParse({
      ...valid,
      socialLinks: [{ platform: "测试", handle: "账号", url: "http://example.com/profile" }],
    });
    expect(result.success).toBe(false);
  });
});

describe("行程时间轴内容", () => {
  it("按行程日期排序且事件 ID 唯一", () => {
    const dates = timelineEvents.map((event) => event.date);
    const ids = timelineEvents.map((event) => event.id);
    expect(dates).toEqual([...dates].sort());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("允许不关联嘉宾和视频的独立事件", () => {
    const valid = timelineEvents[0];
    const result = timelineEventSchema.safeParse({ ...valid, participants: [], videoIds: [] });
    expect(result.success).toBe(true);
  });

  it("拒绝结束日期早于开始日期", () => {
    const valid = timelineEvents[0];
    const result = timelineEventSchema.safeParse({ ...valid, date: "2026-08-20", endDate: "2026-08-19" });
    expect(result.success).toBe(false);
  });
});

describe("音乐内容", () => {
  it("播放列表中的歌曲 ID 唯一", () => {
    const ids = music.tracks.map((track) => track.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("拒绝 public/audio 以外的歌曲路径", () => {
    const result = musicSchema.safeParse({
      ...music,
      tracks: [{ id: "unsafe-track", title: "测试", artist: "", src: "/uploads/test.mp3" }],
    });
    expect(result.success).toBe(false);
  });

  it("只允许网易云外链播放器地址", () => {
    expect(musicSchema.safeParse({ ...music, neteaseEmbedUrl: "https://music.163.com/outchain/player?type=0&id=123" }).success).toBe(true);
    expect(musicSchema.safeParse({ ...music, neteaseEmbedUrl: "https://example.com/outchain/player?type=0&id=123" }).success).toBe(false);
    expect(musicSchema.safeParse({ ...music, neteaseEmbedUrl: "javascript:alert(1)" }).success).toBe(false);
  });
});

describe("首页轮播内容", () => {
  it("轮播顺序和关联视频唯一", () => {
    const orders = homeMomentsConfig.moments.map((moment) => moment.order);
    const videoIds = homeMomentsConfig.moments.map((moment) => moment.videoId);
    expect(new Set(orders).size).toBe(orders.length);
    expect(new Set(videoIds).size).toBe(videoIds.length);
  });

  it("拒绝首页素材目录以外的视频", () => {
    const result = homeMomentsSchema.safeParse({
      ...homeMomentsConfig,
      moments: homeMomentsConfig.moments.map((moment, index) => index === 0 ? { ...moment, videoSrc: "/uploads/test.mp4" } : moment),
    });
    expect(result.success).toBe(false);
  });

  it("活动入口可关闭或调整到轮播末尾", () => {
    const disabled = resolveHomeMoments({
      ...homeMomentsConfig,
      promotion: { ...homeMomentsConfig.promotion, enabled: false, placement: "last" },
    });
    expect(disabled.promotion).toBeUndefined();
  });

  it("拒绝外部活动入口和非图片目录海报", () => {
    expect(homeMomentsSchema.safeParse({
      ...homeMomentsConfig,
      promotion: { ...homeMomentsConfig.promotion, href: "https://example.com" },
    }).success).toBe(false);
    expect(homeMomentsSchema.safeParse({
      ...homeMomentsConfig,
      promotion: { ...homeMomentsConfig.promotion, imageSrc: "/uploads/promotion.webp" },
    }).success).toBe(false);
  });
});

describe("发布元数据", () => {
  it("人物 sitemap 使用人物及视频中的最新日期", () => {
    const yamzzi = sitemap().find((entry) => entry.url.endsWith("/people/guest1"));
    expect(yamzzi?.lastModified).toBe("2025-07-17");
  });

  it("搜索引擎不会抓取本地维护路径", () => {
    const rules = robots().rules;
    expect(rules).toMatchObject({ disallow: expect.arrayContaining(["/manage", "/api/"]) });
  });
});
