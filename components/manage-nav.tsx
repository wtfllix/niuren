import Link from "next/link";

export function ManageNav({ active }: { active: "people" | "events" | "videos" | "home" | "music" | "ranking" | "danmu-hot" }) {
  return (
    <nav className="manager-section-nav" aria-label="维护内容分类">
      <Link className={active === "events" ? "is-active" : ""} href="/manage/events">行程节点</Link>
      <Link className={active === "people" ? "is-active" : ""} href="/manage">嘉宾档案</Link>
      <Link className={active === "videos" ? "is-active" : ""} href="/manage/videos">视频资料库</Link>
      <Link className={active === "home" ? "is-active" : ""} href="/manage/home">首页轮播</Link>
      <Link className={active === "ranking" ? "is-active" : ""} href="/manage/ranking">夯拉榜</Link>
      <Link className={active === "danmu-hot" ? "is-active" : ""} href="/manage/danmu-hot">弹幕热榜</Link>
      <Link className={active === "music" ? "is-active" : ""} href="/manage/music">音乐播放器</Link>
    </nav>
  );
}
