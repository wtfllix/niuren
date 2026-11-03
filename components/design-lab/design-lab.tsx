"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, CirclePause, Fingerprint, Layers3, Play, Sparkles } from "lucide-react";
import { PersonCard } from "@/components/person-card";
import type { PersonSummary } from "@/lib/types";
import styles from "./design-lab.module.css";

const mockPerson: PersonSummary = {
  id: "lab-001", slug: "design-lab-demo", name: "牛崽的午后放映室",
  aliases: [], summary: "收集一点快乐，把普通的日子过成值得回放的片段。",
  firstSeen: "2026-11-02", tags: ["牛棚日常", "演示内容"],
  timelinePhoto: "/companion/cow/active.png",
};

function Sketch({ kind = "curve" }: { kind?: "curve" | "orbit" | "leaf" }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    let cancelled = false;
    const svg = ref.current;
    if (!svg) return;
    void import("roughjs").then(({ default: rough }) => {
      if (cancelled) return;
      const painter = rough.svg(svg);
      const color = getComputedStyle(svg).getPropertyValue("--sketch-ink").trim();
      const options = { stroke: color, strokeWidth: 1.8, roughness: 1.3, seed: 17 };
      svg.replaceChildren(kind === "leaf"
        ? painter.path("M12 45 C3 27 17 10 39 8 C40 30 31 44 12 45 M8 55 Q18 31 34 15 M17 36 L16 23 M23 28 L34 26", { ...options, strokeWidth: 1.1, roughness: .8, fill: "#c5d0ad", fillStyle: "solid" })
        : kind === "curve"
        ? painter.path("M8 38 C80 2 125 72 210 33 S325 16 386 32", options)
        : painter.ellipse(195, 130, 330, 208, { ...options, strokeLineDash: [7, 7] }));
    }).catch(() => { /* The static SVG fallback keeps the decoration available offline. */ });
    return () => { cancelled = true; };
  }, [kind]);
  return <svg ref={ref} data-lab-sketch={kind} className={kind === "leaf" ? styles.leaf : kind === "curve" ? styles.curve : styles.orbit} viewBox={kind === "leaf" ? "0 0 48 64" : kind === "curve" ? "0 0 394 72" : "0 0 390 260"} aria-hidden="true">
    <path d={kind === "leaf" ? "M12 45 C3 27 17 10 39 8 C40 30 31 44 12 45 M8 55 Q18 31 34 15" : kind === "curve" ? "M8 38 C80 2 125 72 210 33 S325 16 386 32" : "M30 130a165 104 0 1 0 330 0a165 104 0 1 0-330 0"} fill="none" stroke="currentColor" />
  </svg>;
}

export function DesignLab() {
  const [reduce, setReduce] = useState(false);
  const [checked, setChecked] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [feedback, setFeedback] = useState("点一点，感受有温度的反馈。");
  return <div className={styles.lab} data-reduce={reduce}>
    <div className={styles.wrap}>
      <header className={styles.header}>
        <Link href="/" aria-label="返回三千牛棚首页"><Image src="/images/site-brand.png" alt="三千牛棚" width={2111} height={745} sizes="190px" className={styles.logo} priority /></Link>
        <span className={styles.labBadge}>设计实验室 <span> / V1</span></span>
        <Link href="/" className={styles.back}>回到牛棚 <ArrowUpRight size={15} aria-hidden="true" /></Link>
      </header>

      <section className={styles.intro} aria-labelledby="lab-title">
        <div>
          <p className={styles.eyebrow}><span /> NIUPENG DESIGN STUDY · 001</p>
          <h1 id="lab-title">让界面轻轻浮起，<br />让<span>温暖</span>留在手边。</h1>
          <p className={styles.lead}>一点立体，一笔手绘。<br />探索三千牛棚熟悉的颜色，和更有触感的日常。</p>
        </div>
        <aside className={styles.welcome} aria-label="手绘与现代 UI 融合示例">
          <span className={styles.note}>牛崽陪你，慢慢探索</span>
          <Sketch kind="orbit" />
          <Image src="/companion/cow/active.png" alt="戴着皇冠、坐在键盘前的官方牛崽" width={1254} height={1254} sizes="(max-width: 640px) 280px, 340px" className={styles.cow} priority />
          <span className={styles.welcomeStar} aria-hidden="true">✳</span>
          <div className={styles.welcomeLabel}><span className={styles.greenDot} /> 今天，也要开开心心的。</div>
        </aside>
      </section>

      <div className={styles.toolbar}>
        <span><Layers3 size={17} aria-hidden="true" /> 轻立体 × 手绘绘本 <small>交互原型 · 全部为模拟数据</small></span>
        <label className={styles.motionControl}><input type="checkbox" checked={reduce} onChange={event => setReduce(event.target.checked)} /><span className={styles.switch} aria-hidden="true" /> 减少动画</label>
        <p className={styles.systemHint}>已遵循系统的减少动态效果设置</p>
      </div>

      <section className={styles.section} aria-labelledby="buttons-title">
        <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>01 / TOUCH & FEEL</p><h2 id="buttons-title">按钮，也有一点小性格。</h2></div><p>悬浮试试，再轻轻按下。</p></div>
        <div className={styles.buttonBoard}>
          <div className={styles.buttonCell}><span className={styles.sampleLabel}>原版 <small>现有首页样式</small></span><button type="button" className="primary-button" onClick={() => setFeedback("原版按钮：熟悉的描边与硬阴影。")}>逛逛牛棚 <ArrowUpRight size={17} aria-hidden="true" /></button><p>描边 · 平面投影</p></div>
          {(["soft", "medium", "bold"] as const).map((strength, index) => <div className={styles.buttonCell} key={strength}><span className={styles.sampleLabel}>0{index + 1} <small>{["微浮起", "轻实体 · 推荐", "明显触感"][index]}</small></span><button type="button" className={`${styles.depthButton} ${styles[strength]}`} onClick={() => setFeedback(`${["微浮起", "轻实体", "明显触感"][index]}：这是一枚本地演示导航按钮。`)}>逛逛牛棚 <ArrowUpRight size={17} aria-hidden="true" /></button><p>{["2 px 厚度 · 安静陪伴", "4 px 厚度 · 恰到好处", "7 px 厚度 · 多一点趣味"][index]}</p></div>)}
        </div>
        <p className={styles.feedback} role="status">{feedback}</p>
      </section>

      <section className={styles.experiences} aria-label="签到与媒体交互实验">
        <article className={styles.checkinCard}>
          <p className={styles.eyebrow}>02 / A LITTLE RITUAL</p>
          <div className={styles.checkinHeading}><h2>今天也来挤一挤。</h2><span aria-hidden="true">✳</span></div>
          <p>一份小小的仪式感，让每次相见都有回响。</p>
          <div className={styles.checkinAction}><button type="button" className={`${styles.depthButton} ${styles.checkinButton}`} disabled={checked} onClick={() => setChecked(true)}>{checked ? <Check size={20} aria-hidden="true" /> : <Fingerprint size={22} aria-hidden="true" />}{checked ? "今日已打卡" : "今日打卡"}<span>{checked ? "✓" : "+1"}</span></button><span>演示累计 <strong>{checked ? "08" : "07"}</strong> 天</span></div>
          <p className={styles.checkinStatus} role="status">{checked ? "演示打卡成功！这份快乐仅保留在本页。" : "按下试试，感受按钮轻轻落下。"}</p>
          <button type="button" className={styles.reset} onClick={() => setChecked(false)} disabled={!checked}>重置演示</button>
          <Sketch />
          <span className={styles.handNote}>把平凡的一天，也好好收藏。</span>
        </article>
        <article className={styles.mediaCard}>
          <div className={styles.mediaArt}><span className={styles.mediaBadge}>牛棚放映室 · 演示</span><Image src="/companion/cow/active.png" alt="牛崽在桌前陪伴大家" width={1254} height={1254} sizes="(max-width: 640px) 85vw, 430px" /><button type="button" className={styles.play} aria-label={playing ? "暂停媒体演示" : "播放媒体演示"} aria-pressed={playing} onClick={() => setPlaying(!playing)}>{playing ? <CirclePause aria-hidden="true" /> : <Play aria-hidden="true" />}</button><span className={styles.mediaTime}>PREVIEW / 00:30</span></div>
          <div className={styles.mediaBody}><p className={styles.eyebrow}>03 / STORIES TO KEEP</p><h2>和牛崽一起，浪费一点好时光。</h2><p role="status">{playing ? "正在演示播放状态 · 无真实音视频请求" : "给忙碌按下暂停，给快乐留个位置。"}</p><span>生活碎片 <span aria-hidden="true">·</span> 模拟媒体卡片 <Sparkles size={16} aria-hidden="true" /></span></div>
        </article>
      </section>

      <section id="card-material-study" className={styles.section} aria-labelledby="cards-title">
        <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>04 / SAME STORY, NEW TEXTURE · V2</p><h2 id="cards-title">同一张卡片，三种触感。</h2></div><p>相同内容与图片 · 先看静态，再感受交互</p></div>
        <div className={styles.comparison} data-lab-comparison>
          {([
            { id: "a", label: "A / 网站原版", note: "品牌描边 · 彩色硬阴影", className: styles.oldCard },
            { id: "b", label: "B / 融合新版", note: "V1 · 柔和高光与圆角", className: styles.newCard },
            { id: "c", label: "C / 融合风 V2 · 精致实体卡片", note: "奶油陶纸 · 嵌入托盘 · 左上柔光", className: styles.materialCard },
          ] as const).map(variant => <div key={variant.id} className={variant.className} data-lab-variant={variant.id}><div className={styles.compareLabel}><span>{variant.label}</span><small>{variant.note}</small></div><div className={styles.cardStage} onClickCapture={event => { event.preventDefault(); setFeedback("示例卡片已选中，内容仅供视觉比较。"); }}><PersonCard person={mockPerson} />{variant.id === "c" && <Sketch kind="leaf" />}</div></div>)}
        </div>
        <div className={styles.materialLegend}><span>关于 C 的四层触感</span><p><b>01</b> 奶油暖色面层 <b>02</b> 米金双层边缘 <b>03</b> 嵌入式图片托盘 <b>04</b> 一片手绘叶子</p><small>所有层次在减少动画模式下依然保留。</small></div>
      </section>
      <footer className={styles.footer}><span>三千牛棚 <span aria-hidden="true">/</span> 视觉实验 V1</span><p>熟悉的牛棚，一点新的手感。</p><span>等待人工确认 · 尚未应用到首页</span></footer>
    </div>
  </div>;
}
