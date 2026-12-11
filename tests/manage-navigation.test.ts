import { describe, expect, it } from "vitest";
import { manageSectionsForEnvironment } from "@/components/manage-nav";

describe("management navigation visibility", () => {
  it("shows every existing entry in development", () => {
    const links = manageSectionsForEnvironment(true).flatMap((group) => group.links);
    expect(links).toHaveLength(15);
    expect(links.map((link) => link.label)).toEqual([
      "行程节点",
      "嘉宾档案",
      "视频资料库",
      "首页轮播",
      "音乐播放器",
      "夯拉榜",
      "放映厅",
      "公告管理",
      "留言审核",
      "弹幕热榜",
      "赛事预测",
      "用户管理",
      "公仔商店",
      "牛棚语音",
      "运营监控",
    ]);
  });

  it("hides local-only entries outside development while preserving online operations", () => {
    const labels = manageSectionsForEnvironment(false).flatMap((group) => group.links).map((link) => link.label);
    expect(labels).toEqual(["放映厅", "公告管理", "留言审核", "弹幕热榜", "赛事预测", "用户管理", "公仔商店", "牛棚语音", "运营监控"]);
    expect(labels).not.toContain("行程节点");
    expect(labels).not.toContain("视频资料库");
    expect(labels).not.toContain("音乐播放器");
  });
});
