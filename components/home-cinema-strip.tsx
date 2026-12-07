import Image from "next/image";
import Link from "next/link";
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
        <Image
          src="/images/cinema/home-entry.webp"
          alt="牛棚放映厅 · 按游戏翻阅直播切片"
          width={600}
          height={600}
          sizes="(max-width: 820px) 152px, 192px"
          className={styles.image}
          priority
        />
      </Link>
    </div>
  );
}
