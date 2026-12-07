import Link from "next/link";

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

function ManageLink({ active, section, href, children }: {
  active: ManageSection;
  section: ManageSection;
  href: string;
  children: React.ReactNode;
}) {
  if (active === section) return <span className="is-active">{children}</span>;
  return <Link href={href}>{children}</Link>;
}

export function ManageNav({ active }: { active: ManageSection }) {
  const isDevelopment = process.env.NODE_ENV === "development";

  return (
    <nav className="manager-section-nav" aria-label="管理模块">
      {isDevelopment ? <>
        <ManageLink active={active} section="events" href="/manage/events">行程节点</ManageLink>
        <ManageLink active={active} section="people" href="/manage">嘉宾档案</ManageLink>
        <ManageLink active={active} section="videos" href="/manage/videos">视频资料库</ManageLink>
        <ManageLink active={active} section="home" href="/manage/home">首页轮播</ManageLink>
        <ManageLink active={active} section="ranking" href="/manage/ranking">夯拉榜</ManageLink>
      </> : null}
      <ManageLink active={active} section="analytics" href="/manage/analytics">运营监控</ManageLink>
      <ManageLink active={active} section="comments" href="/manage/comments">留言审核</ManageLink>
      <ManageLink active={active} section="danmu-hot" href="/manage/danmu-hot">弹幕热榜</ManageLink>
      <ManageLink active={active} section="users" href="/manage/users">用户管理</ManageLink>
      <ManageLink active={active} section="announcements" href="/manage/announcements">公告管理</ManageLink>
      <ManageLink active={active} section="cinema" href="/manage/cinema">放映厅</ManageLink>
      <ManageLink active={active} section="voice" href="/manage/voice">牛棚语音</ManageLink>
      <ManageLink active={active} section="companions" href="/manage/companions">公仔商店</ManageLink>
      <ManageLink active={active} section="shanghai-2026" href="/manage/shanghai-2026">赛事预测</ManageLink>
      {isDevelopment ? <ManageLink active={active} section="music" href="/manage/music">音乐播放器</ManageLink> : null}
    </nav>
  );
}
