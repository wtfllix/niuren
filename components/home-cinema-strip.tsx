import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import styles from "./home-cinema-strip.module.css";

export function HomeCinemaStrip() {
  return (
    <div className={styles.wrap}>
      <Link
        href="/cinema"
        className={styles.card}
        data-traveler-occlude-target
        aria-label="前往牛棚放映厅，按游戏翻阅直播切片"
      >
        <span className={styles.thumb}>
          <Image
            src="/images/cinema/home-entry.webp"
            alt="牛棚放映厅 · 按游戏翻阅直播切片"
            width={600}
            height={600}
            sizes="(max-width: 820px) 152px, 92px"
            className={styles.image}
            priority
          />
        </span>
        <span className={styles.info}>
          <strong className={styles.title}>牛棚放映厅</strong>
          <small className={styles.subtitle}>按游戏翻阅直播切片</small>
          <span className={styles.cta}>
            <span>去看看</span>
            <ArrowRight size={13} aria-hidden="true" />
          </span>
        </span>
      </Link>
    </div>
  );
}
