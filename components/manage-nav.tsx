import Link from "next/link";

export function ManageNav({ active }: { active: "people" | "home" | "music" }) {
  return (
    <nav className="manager-section-nav" aria-label="维护内容分类">
      <Link className={active === "people" ? "is-active" : ""} href="/manage">人物节点</Link>
      <Link className={active === "home" ? "is-active" : ""} href="/manage/home">首页轮播</Link>
      <Link className={active === "music" ? "is-active" : ""} href="/manage/music">音乐播放器</Link>
    </nav>
  );
}
