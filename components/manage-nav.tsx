"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AudioLines,
  CalendarDays,
  Clapperboard,
  Flame,
  Goal,
  Images,
  Megaphone,
  MessageSquareText,
  Music2,
  ShoppingBag,
  Trophy,
  UserCog,
  UsersRound,
  Video,
  type LucideIcon,
} from "lucide-react";

type ManageSection =
  | "analytics"
  | "companions"
  | "comments"
  | "danmu-hot"
  | "users"
  | "shanghai-2026"
  | "announcements"
  | "cinema"
  | "voice"
  | "people"
  | "events"
  | "videos"
  | "home"
  | "music"
  | "ranking";

type ManageLinkDefinition = {
  section: ManageSection;
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  developmentOnly?: boolean;
};

const groups: Array<{ label: string; links: ManageLinkDefinition[] }> = [
  {
    label: "内容维护",
    links: [
      { section: "events", href: "/manage/events", label: "行程节点", description: "行程、影像与 Journey 插画", icon: CalendarDays, developmentOnly: true },
      { section: "people", href: "/manage", label: "嘉宾档案", description: "人物资料与视频关联", icon: UsersRound, developmentOnly: true },
      { section: "videos", href: "/manage/videos", label: "视频资料库", description: "B站视频、封面与引用", icon: Video, developmentOnly: true },
      { section: "home", href: "/manage/home", label: "首页轮播", description: "首页片段与活动入口", icon: Images, developmentOnly: true },
      { section: "music", href: "/manage/music", label: "音乐播放器", description: "背景音乐与播放列表", icon: Music2, developmentOnly: true },
      { section: "ranking", href: "/manage/ranking", label: "夯拉榜", description: "榜单与候选图片", icon: Trophy, developmentOnly: true },
      { section: "cinema", href: "/manage/cinema", label: "放映厅", description: "游戏分类与直播切片", icon: Clapperboard },
    ],
  },
  {
    label: "社区运营",
    links: [
      { section: "announcements", href: "/manage/announcements", label: "公告管理", description: "全站公告与确认状态", icon: Megaphone },
      { section: "comments", href: "/manage/comments", label: "留言审核", description: "人物、行程与便利贴", icon: MessageSquareText },
      { section: "danmu-hot", href: "/manage/danmu-hot", label: "弹幕热榜", description: "人工精选与实时导入", icon: Flame },
      { section: "shanghai-2026", href: "/manage/shanghai-2026", label: "赛事预测", description: "赛程、结果与竞猜状态", icon: Goal },
    ],
  },
  {
    label: "服务与管理",
    links: [
      { section: "users", href: "/manage/users", label: "用户管理", description: "账号状态与基础资料", icon: UserCog },
      { section: "companions", href: "/manage/companions", label: "公仔商店", description: "商品、素材与购买记录", icon: ShoppingBag },
      { section: "voice", href: "/manage/voice", label: "牛棚语音", description: "号码、频道与审计", icon: AudioLines },
      { section: "analytics", href: "/manage/analytics", label: "运营监控", description: "用户、互动与实时状态", icon: Activity },
    ],
  },
];

export function manageSectionsForEnvironment(isDevelopment: boolean) {
  return groups
    .map((group) => ({
      label: group.label,
      links: group.links.filter((item) => isDevelopment || !item.developmentOnly),
    }))
    .filter((group) => group.links.length > 0);
}

function sectionFromPath(pathname: string): ManageSection {
  if (pathname === "/manage") return "people";
  const match = groups.flatMap((group) => group.links)
    .filter((item) => item.href !== "/manage" && (pathname === item.href || pathname.startsWith(`${item.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match?.section ?? "people";
}

export function ManageNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = sectionFromPath(pathname);
  const isDevelopment = process.env.NODE_ENV === "development";

  return (
    <nav className="manage-nav" aria-label="管理模块">
      {groups.map((group) => {
        const links = manageSectionsForEnvironment(isDevelopment).find((item) => item.label === group.label)?.links ?? [];
        if (!links.length) return null;
        return (
          <section className="manage-nav-group" key={group.label}>
            <h2>{group.label}</h2>
            <div>
              {links.map((item) => {
                const Icon = item.icon;
                const current = active === item.section;
                return (
                  <Link
                    key={item.section}
                    href={item.href}
                    className={current ? "is-active" : undefined}
                    aria-current={current ? "page" : undefined}
                    onClick={onNavigate}
                  >
                    <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                    <span><strong>{item.label}</strong><small>{item.description}</small></span>
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </nav>
  );
}
