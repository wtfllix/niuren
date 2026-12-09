import Image from "next/image";
import Link from "next/link";
import styles from "./home-cinema-strip.module.css";

export function HomeCinemaStrip() {
  return (
    <div className={styles.wrap}>
      <Link
        href="/cinema"
        className={styles.button}
        data-traveler-occlude-target
        aria-label="前往牛棚放映厅，按游戏翻阅直播切片"
      >
        <span className={styles.baseWrap} aria-hidden="true">
          <span className={styles.base} />
        </span>
        <span className={styles.surface}>
          <Image
            src="/images/cinema/home-entry-marquee.webp"
            alt=""
            width={1440}
            height={538}
            sizes="(max-width: 514px) calc(100vw - 32px), (max-width: 820px) 482px, 426px"
            className={styles.image}
            priority
          />
        </span>
      </Link>
    </div>
  );
}
