import type { Metadata } from "next";
import Link from "next/link";
import { readFile } from "node:fs/promises";
import path from "node:path";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./guide.css";

export const metadata: Metadata = {
  title: "直播助手使用指南",
  description: "三千牛棚直播助手的安装、账号绑定、自动打卡、热门弹幕与常见问题。",
  alternates: { canonical: "/account/live-checkin-guide" },
};

export default async function LiveCheckinGuidePage() {
  const guide = await readFile(path.join(process.cwd(), "docs/LIVE_CHECKIN_USER_GUIDE.md"), "utf8");
  const headings = [...guide.matchAll(/^## (.+)$/gm)].map((match) => match[1]);

  return <article className="shell live-checkin-guide">
    <header className="live-checkin-guide-top">
      <Link href="/account">← 返回我的账号</Link>
      <a href="/account/live-checkin-guide/script.user.js" download>下载直播助手脚本</a>
    </header>
    <nav className="live-checkin-guide-nav" aria-label="指南目录">
      {headings.map((heading, index) => <a key={heading} href={`#guide-section-${index + 1}`}>{heading}</a>)}
    </nav>
    <div className="live-checkin-guide-content">
      <Markdown remarkPlugins={[remarkGfm]} components={{
        h2({ children }) {
          const index = headings.indexOf(String(children));
          return <h2 id={`guide-section-${index + 1}`}>{children}</h2>;
        },
        a({ href, children }) {
          if (href === "../scripts/userscripts/niu123-huya-checkin.user.js") {
            return <a href="/account/live-checkin-guide/script.user.js" download>{children}</a>;
          }
          if (href === "https://niu123.net/account") return <Link href="/account">{children}</Link>;
          return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
        },
        table({ children }) {
          return <div className="live-checkin-guide-table" role="region" aria-label="操作说明表格" tabIndex={0}><table>{children}</table></div>;
        },
      }}>{guide}</Markdown>
    </div>
    <footer className="live-checkin-guide-footer"><Link href="/account">返回我的账号，设置直播联动 →</Link></footer>
  </article>;
}
