import { describe, expect, it } from "vitest";
import { people, personSchema } from "@/lib/content";
import { homeMomentsConfig, homeMomentsSchema } from "@/lib/home-moments";
import { music, musicSchema } from "@/lib/music";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

describe("人物内容", () => {
  it("按首次出现时间排序", () => {
    const dates = people.map((person) => person.firstSeen);
    expect(dates).toEqual([...dates].sort());
  });

  it("人物和视频永久 ID 全局唯一", () => {
    const personIds = people.map((person) => person.id);
    const videoIds = people.flatMap((person) => person.videos.map((video) => video.id));
    expect(new Set(personIds).size).toBe(personIds.length);
    expect(new Set(videoIds).size).toBe(videoIds.length);
  });

  it("拒绝非 Bilibili 视频地址", () => {
    const valid = people[0];
    const result = personSchema.safeParse({
      ...valid,
      videos: [{ ...valid.videos[0], bilibiliUrl: "https://example.com/video/1" }],
    });
    expect(result.success).toBe(false);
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
