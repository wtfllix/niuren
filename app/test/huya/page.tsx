import type { Metadata } from "next";
import { ArrowUpRight, Radio } from "lucide-react";
import styles from "./huya.module.css";

export const metadata: Metadata = {
  title: "虎牙直播嵌入测试",
  description: "虎牙 116864 直播间的嵌入效果预览。",
  alternates: { canonical: "/test/huya" },
  robots: { index: false, follow: false },
};

export default function HuyaTestPage() {
  return (
    <div className={`shell ${styles.page}`}>
      <header className={styles.heading}>
        <p className="eyebrow">LIVE / 直播预览</p>
        <h1>一起看直播</h1>
        <p className={styles.description}>虎牙直播间 116864 · 嵌入效果测试</p>
      </header>

      <section className={styles.card} aria-label="虎牙直播播放器">
        <div className={styles.toolbar}>
          <span className={styles.label}><Radio size={17} aria-hidden="true" /> 虎牙直播</span>
          <a href="https://www.huya.com/116864" target="_blank" rel="noopener noreferrer">
            去直播间 <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
        <div className={styles.player}>
          <iframe
            title="虎牙 116864 直播间"
            width="100%"
            height="100%"
            frameBorder="0"
            scrolling="no"
            src="https://liveshare.huya.com/iframe/116864"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
          />
        </div>
        <div className={styles.caption}>
          <span>房间号 116864</span>
          <span>16:9 自适应播放器</span>
        </div>
      </section>

      <p className={styles.note}>如果画面没有播放，可以点击播放器内的播放按钮，或前往虎牙直播间观看。</p>
    </div>
  );
}
