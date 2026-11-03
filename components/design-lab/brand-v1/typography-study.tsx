"use client";

import styles from "./typography.module.css";

export type TypographyMode = "current" | "island";
export type FontLoadState = "idle" | "loading" | "loaded" | "error";

export function TypographyStudy({ mode, state, onChange }: { mode: TypographyMode; state: FontLoadState; onChange: (mode: TypographyMode) => void }) {
  return <section className={styles.study} id="typography" aria-labelledby="typography-title">
    <div className={styles.heading}><div><h2 id="typography-title">字体，也有自己的温度。</h2><p>同一份内容与材质，只切换字体。原有字号、行高与容器规则保持不变。</p></div><div className={styles.modes} role="group" aria-label="字体模式"><button type="button" aria-pressed={mode === "current"} onClick={() => onChange("current")}>Current 字体</button><button type="button" aria-pressed={mode === "island"} onClick={() => onChange("island")}>Island 字体</button></div></div>
    <p className={styles.loadState} aria-live="polite">{state === "idle" ? "Current 使用现有系统字体。Island 首次约 3.36 MiB，选择后仅在实验页启用。" : state === "loading" ? "Island 字体加载中，文字先使用系统回退，不等待下载。" : state === "loaded" ? "六个字体文件已加载。Island：Nunito 拉丁与数字 + Noto Sans SC 中文。" : "Island 字体未能完整加载，已保留系统回退。再次选择 Island 可重试。"}</p>
    <div className={styles.samples}>
      <div className={styles.forest}><span className={styles.caption}>深森林绿 · 标题与导航 700</span><h3 data-font-probe="chinese">牛崽的午后放映室</h3><p data-font-probe="body">收集一点快乐，把普通的日子过成值得回放的片段。</p><p className={styles.latin} data-font-probe="latin">A little joy, every day.</p><span className={styles.sampleLabel}>牛棚日常 · 温暖陪伴</span></div>
      <div className={styles.brown}><span className={styles.caption}>官方暖棕 · 正文 500 / 数字 900</span><h3>牛崽的午后放映室</h3><p>收集一点快乐，把普通的日子过成值得回放的片段。</p><p className={styles.digits} data-font-probe="digits">0123456789 <small>128 天 · 24 个片段</small></p><span className={styles.sampleLabel}>牛棚日常 · 温暖陪伴</span></div>
    </div>
    <p className={styles.footnote}>Island 遵循官方字体家族与角色字重；中文文件最高为 700，中文 900 会匹配 700，关闭人工加粗。未覆盖字符按系统回退。</p>
  </section>;
}
