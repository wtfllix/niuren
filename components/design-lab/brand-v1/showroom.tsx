"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Bell, Check, Fingerprint, Leaf, Play, Plus, SlidersHorizontal } from "lucide-react";
import { CompanionToastProvider, useCompanionToast } from "@/components/companion/companion-toast";
import { BrandButton, BrandModal, BrandNotification, BrandSurface, BrandSwitch, BrandTabs, BrandTag, BrandTooltip, MaterialBadge, brandStyles as ui, type BrandSettings, type Material } from "./primitives";
import { DayExperience } from "./day-experience";
import { loadIslandFonts } from "./island-fonts";
import { TypographyStudy, type FontLoadState, type TypographyMode } from "./typography-study";
import typeStyles from "./typography.module.css";
import "./tokens.css";
import styles from "./showroom.module.css";

function DrawnPath() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    let stopped = false;
    const svg = ref.current;
    if (!svg) return;
    void import("roughjs").then(({ default: rough }) => {
      if (stopped) return;
      const color = getComputedStyle(svg).color;
      svg.replaceChildren(rough.svg(svg).path("M8 32 C 72 4 110 59 172 30 S 270 13 304 25", { stroke: color, strokeWidth: 1.6, roughness: 1.2, seed: 31 }));
    }).catch(() => {});
    return () => { stopped = true; };
  }, []);
  return <svg ref={ref} viewBox="0 0 312 64" className={styles.drawnPath} aria-hidden="true"><path d="M8 32 C72 4 110 59 172 30 S270 13 304 25" fill="none" stroke="currentColor" /></svg>;
}

function SectionHeading({ index, title, description }: { index: string; title: string; description: string }) {
  return <div className={styles.sectionHeading}><span>{index}</span><div><h2>{title}</h2><p>{description}</p></div></div>;
}

function ShowroomContent({ initialTypography }: { initialTypography: TypographyMode }) {
  const [settings, setSettings] = useState<BrandSettings>({ theme: "brand", depth: "medium", reduced: false });
  const [fontMode, setFontMode] = useState<TypographyMode>(initialTypography);
  const [fontState, setFontState] = useState<FontLoadState>(initialTypography === "island" ? "loading" : "idle");
  useEffect(() => {
    if (initialTypography !== "island") return;
    void loadIslandFonts().then(() => setFontState("loaded")).catch(() => setFontState("error"));
  }, [initialTypography]);
  const chooseTypography = (mode: TypographyMode) => {
    setFontMode(mode);
    if (mode !== "island" || fontState === "loading" || fontState === "loaded") return;
    setFontState("loading");
    void loadIslandFonts().then(() => setFontState("loaded")).catch(() => setFontState("error"));
  };
  const [feedback, setFeedback] = useState("试着悬浮、按下，或使用 Tab 键探索。");
  const [saved, setSaved] = useState(false);
  const [checkedIn, setCheckedIn] = useState(false);
  const [nickname, setNickname] = useState("牛棚小住客");
  const [place, setPlace] = useState("garden");
  const [mail, setMail] = useState(true);
  const [rest, setRest] = useState(true);
  const [tab, setTab] = useState("daily");
  const [modal, setModal] = useState(false);
  const modalOpener = useRef<HTMLButtonElement | null>(null);
  const openModal = (opener: HTMLButtonElement) => {
    modalOpener.current = opener;
    setModal(true);
  };
  const closeModal = () => {
    setModal(false);
    requestAnimationFrame(() => {
      if (modalOpener.current?.isConnected) modalOpener.current.focus({ preventScroll: true });
    });
  };
  const notify = useCompanionToast();
  const demo = (message: string) => setFeedback(message);
  const showToast = () => notify({ type: "success", message: "仅保存在这间样板间，没有写入账号。", key: "brand-demo" });

  return <div className={`${styles.scope} ${fontMode === "island" ? typeStyles.island : ""}`} data-niu-type={fontMode} data-niu-font-state={fontState} data-niu-theme={settings.theme} data-niu-depth={settings.depth} data-niu-motion={settings.reduced ? "reduced" : "normal"}>
    <div className={styles.wrap}>
      <header className={styles.header}>
        <Link href="/" aria-label="回到三千牛棚首页"><Image src="/images/site-brand.png" alt="三千牛棚" width={2111} height={745} sizes="180px" priority className={styles.logo} /></Link>
        <span className={styles.headerLabel}>品牌视觉组件样板间 <small>V1</small></span>
        <Link href="/design-lab" className={styles.back}><ArrowLeft size={14} aria-hidden="true" /> 原有对比实验</Link>
      </header>

      <section className={styles.hero} aria-labelledby="showroom-title">
        <div><p className={styles.kicker}><span /> NIUPENG DESIGN SYSTEM / STUDY 01</p><h1 id="showroom-title">熟悉的牛棚，<br />更有<span>手感</span>的日常。</h1><p className={styles.lead}>把一束柔光、一点厚度，和牛崽的温暖，<br />放进每一次轻轻点击里。</p><div className={styles.heroNote}><Leaf size={16} aria-hidden="true" /> 现代轻实体控件 <span>与</span> 原创手绘美术</div></div>
        <div className={styles.materialStudy} aria-label="三种品牌材质">
          <div className={styles.studyCaption}>同一束光，不同的触感。<span>LIGHT FROM TOP LEFT</span></div>
          <div className={styles.materialTiles}>{([{ material: "cream", label: "奶油白", word: "Cream", icon: <Plus /> }, { material: "sage", label: "鼠尾草绿", word: "Sage", icon: <Leaf /> }, { material: "honey", label: "暖金黄", word: "Honey", icon: <Fingerprint /> }] as const).map(item => <div className={styles.materialTile} key={item.material}><BrandButton material={item.material} variant="primary" aria-label={`体验${item.label}材质`} onClick={() => demo(`${item.label}：左上高光与底部实体边缘。`)}>{item.icon}</BrandButton><strong>{item.word}</strong><small>{item.label}</small></div>)}</div>
          <div className={styles.colorStrip}>{["cream", "sage", "forest", "honey", "ink"].map(color => <span key={color} data-swatch={color} title={color} />)}<span className={styles.colorStripLabel}>熟悉的品牌颜色</span></div>
        </div>
      </section>

      <div className={styles.controls} aria-label="样板间控制">
        <div className={styles.modeGroup} role="group" aria-label="视觉模式"><button type="button" aria-pressed={settings.theme === "current"} onClick={() => setSettings(value => ({ ...value, theme: "current" }))}>Current<span>当前视觉</span></button><button type="button" aria-pressed={settings.theme === "brand"} onClick={() => setSettings(value => ({ ...value, theme: "brand" }))}>Brand V1<span>推荐方案</span></button></div>
        <label className={styles.depthControl}><SlidersHorizontal size={14} aria-hidden="true" />立体强度<select aria-label="立体强度" value={settings.depth} onChange={event => setSettings(value => ({ ...value, depth: event.target.value as BrandSettings["depth"] }))}><option value="low">低</option><option value="medium">中 · 推荐</option><option value="high">高</option></select></label>
        <BrandSwitch checked={settings.reduced} onChange={reduced => setSettings(value => ({ ...value, reduced }))} label="减少动画" />
        <span className={styles.systemReduced}>系统已开启减少动态效果</span>
      </div>
      <p className={styles.demoNotice}>全部为模拟数据。切换视觉保留输入与交互状态，刷新后重置。</p>

      <TypographyStudy mode={fontMode} state={fontState} onChange={chooseTypography} />

      <section className={styles.section} id="buttons">
        <SectionHeading index="01" title="按下去，就有回应。" description="三种材质，共享同一套高光、厚度与按压关系。" />
        <div className={styles.buttonGrid}>{([{ material: "cream", name: "Cream Surface", hint: "日常操作 · 轻盈留白" }, { material: "sage", name: "Sage Surface", hint: "辅助操作 · 自然柔和" }, { material: "honey", name: "Honey Surface", hint: "重点操作 · 温暖明确" }] satisfies { material: Material; name: string; hint: string }[]).map(item => <BrandSurface material="cream" elevation="raised-1" key={item.material} className={styles.buttonSample}><div className={styles.sampleHeader}><strong>{item.name}</strong><small>{item.hint}</small></div><BrandButton material={item.material} variant="primary" onClick={() => demo(`${item.name} 主按钮已按下。`)}>逛逛牛棚 <ArrowUpRight size={16} aria-hidden="true" /></BrandButton><div className={styles.buttonPair}><BrandButton material={item.material} onClick={() => demo("次级操作已触发。")}>次级操作</BrandButton><BrandButton material={item.material} variant="ghost" onClick={() => demo("轻量文字操作已触发。")}>了解更多</BrandButton></div><BrandButton material={item.material} disabled>暂不可用</BrandButton></BrandSurface>)}</div>
        <div className={styles.stateRow}><span>状态观察</span><BrandButton material="forest" variant="primary" onClick={() => demo("默认状态按钮已按下。")}>默认 Default</BrandButton><BrandButton material="forest" variant="primary" preview="hover" onClick={() => demo("悬浮状态按钮已按下。")}>悬浮 Hover</BrandButton><BrandButton material="forest" variant="primary" preview="pressed" onClick={() => demo("按压状态按钮已按下。")}>按下 Pressed</BrandButton><small>可交互的状态展示</small></div>
        <p className={styles.feedback} role="status" aria-live="polite">{feedback}</p>
      </section>

      <section className={styles.section} id="cards">
        <SectionHeading index="02" title="一套材质，容纳不同故事。" description="信息、内容与重点展示，通过结构和表面层次表达不同用途。" />
        <div className={styles.cardGrid}>
          <BrandSurface elevation="raised-1" className={styles.infoCard}><span className={styles.category}>INFORMATION / 基础信息</span><div className={styles.profileRow}><span className={styles.avatar}><Leaf size={23} aria-hidden="true" /></span><div><h3>{nickname || "牛棚小住客"}</h3><BrandTag tone="success">牛棚居民</BrandTag></div></div><p>不赶时间的时候，就来牛棚坐坐。这里总有一个熟悉的位置。</p><dl className={styles.stats}><div><dt>相伴时光</dt><dd>128 <small>天</small></dd></div><div><dt>收藏片段</dt><dd>24 <small>个</small></dd></div></dl><BrandButton variant="ghost" onClick={() => demo("这是模拟居民资料卡。")}>查看居民资料 <ArrowUpRight size={15} aria-hidden="true" /></BrandButton></BrandSurface>
          <BrandSurface className={styles.contentCard}><div className={styles.photoWell}><Image src="/companion/cow/active.png" alt="官方牛崽坐在键盘前" width={1254} height={1254} sizes="(max-width: 760px) 85vw, 340px" /></div><div className={styles.contentBody}><span className={styles.category}>STORIES / 内容展示</span><h3>牛崽的午后放映室</h3><p>收集一点快乐，把普通的日子过成值得回放的片段。</p><div className={styles.tags}><BrandTag>牛棚日常</BrandTag><BrandTag>2026.11.02</BrandTag></div><BrandButton material="sage" onClick={() => demo("片段已打开 · 仅演示，无音视频请求。")}><Play size={15} aria-hidden="true" />翻到她的这一页</BrandButton></div></BrandSurface>
          <BrandSurface material="honey" elevation="floating" className={styles.highlightCard}><span className={styles.category}>COLLECTION / 重点展示</span><div className={styles.medalWell}><Image src="/images/account/honors/first_resident-web-v1.webp" alt="官方初代居民勋章：牛崽、房子与钥匙" width={256} height={256} sizes="180px" /></div><BrandTag tone="honey">牛棚纪念收藏</BrandTag><h3>初代居民 · 一起安家</h3><p>把第一次相遇，收藏成一枚小小的纪念。</p><BrandButton material="cream" onClick={event => openModal(event.currentTarget)}>查看纪念故事 <ArrowUpRight size={15} aria-hidden="true" /></BrandButton></BrandSurface>
        </div>
      </section>

      <section className={styles.section} id="labels"><SectionHeading index="03" title="小标记，轻一点就好。" description="标签不争抢注意力，让主要操作留在前面。" /><div className={styles.labelBoard}><div><span className={styles.labelCaption}>Badge</span><span className={styles.bell}><Bell size={23} aria-hidden="true" /><MaterialBadge count={3} /></span></div><div><span className={styles.labelCaption}>Tag</span><div className={styles.tags}><BrandTag>牛棚日常</BrandTag><BrandTag tone="success">手绘收藏</BrandTag></div></div><div><span className={styles.labelCaption}>Status</span><BrandTag tone="success"><span className={styles.statusDot} />一切就绪</BrandTag></div><div><span className={styles.labelCaption}>Counter</span><span className={styles.counter}>已收藏 <strong>24</strong> 个片段</span></div></div></section>

      <section className={styles.section} id="forms"><SectionHeading index="04" title="输入，也可以柔软清晰。" description="熟悉的原生表单、可见的焦点和可靠的键盘操作。" />
        <BrandSurface elevation="raised-1" className={styles.formBoard}><form onSubmit={event => { event.preventDefault(); demo(`演示设置已保存：${nickname || "牛棚小住客"}。`); showToast(); }}><div className={styles.formFields}><label className={ui.field}>居民昵称<input className={ui.input} aria-label="居民昵称" value={nickname} onChange={event => setNickname(event.target.value)} maxLength={24} /></label><label className={ui.field}>喜欢的小角落<select className={ui.select} aria-label="喜欢的小角落" value={place} onChange={event => setPlace(event.target.value)}><option value="garden">牛棚小花园</option><option value="cinema">午后放映室</option><option value="desk">安静书桌</option></select></label></div><div className={styles.formOptions}><label className={ui.checkLabel}><input type="checkbox" checked={mail} onChange={event => setMail(event.target.checked)} />收藏牛棚的新鲜故事</label><BrandSwitch checked={rest} onChange={setRest} label="安静陪伴模式" /></div><BrandButton material="sage" type="submit">保存演示设置 <Check size={15} aria-hidden="true" /></BrandButton></form><div className={styles.tabSample}><span className={styles.labelCaption}>Tabs / 支持左右方向键</span><BrandTabs value={tab} onChange={setTab} label="故事分类" items={[{ id: "daily", label: "日常片段", content: "今天的牛棚，天气刚刚好。留一点空白，给一份不期而遇的快乐。" }, { id: "collection", label: "我的收藏", content: "24 个被好好收藏的瞬间，每一个都有自己的温度。" }, { id: "notes", label: "手写小记", content: "把平凡的一天，也好好记录下来。" }]} /></div></BrandSurface>
      </section>

      <section className={styles.section} id="overlays"><SectionHeading index="05" title="及时回应，适度打扰。" description="复用现有弹窗和通知队列，验证同一套材质在浮层中的表现。" /><BrandSurface elevation="raised-1" className={styles.overlayBoard}><div><span className={styles.labelCaption}>Modal</span><h3>一段小小的停留</h3><p>清晰的标题、可读的正文，和自然归还的焦点。</p><BrandButton material="cream" onClick={event => openModal(event.currentTarget)}>打开演示弹窗</BrandButton></div><div><span className={styles.labelCaption}>Notification</span><h3>回应每一次操作</h3><p>轻量提示自动离开，不打断正在发生的故事。</p><BrandButton material="sage" onClick={showToast}>显示演示通知</BrandButton></div><div><span className={styles.labelCaption}>Tooltip</span><h3>需要时，多解释一点</h3><p>鼠标、键盘和触摸，都能看到这份小提示。</p><BrandTooltip content="实体感来自面色、高光、边缘与分级厚度；减少动画时仍然保留。">了解材质结构</BrandTooltip></div></BrandSurface></section>

      <section className={styles.section} id="brand-story"><SectionHeading index="06" title="把牛棚的温暖，放在一起。" description="一张完整品牌卡片，验证现代控件与手绘美术的共同语言。" /><BrandSurface elevation="floating" className={styles.brandCard}><div className={styles.brandArt}><span className={styles.handwriting}>今天，也要开开心心的。</span><Image src="/companion/cow/active.png" alt="戴皇冠的官方牛崽，在桌前陪你度过午后" width={1254} height={1254} sizes="(max-width: 760px) 85vw, 460px" /><Image src="/images/decor/koboyo/star-cluster.svg" alt="" width={54} height={54} className={styles.starArt} /><DrawnPath /></div><div className={styles.brandBody}><BrandTag tone="success"><Leaf size={13} aria-hidden="true" />牛崽陪伴计划</BrandTag><h3>慢慢来，<br />好时光一直都在。</h3><p>有些快乐不用很盛大。和熟悉的人聊聊天，<br className={styles.desktopBreak} />让牛崽陪你，把今天过得柔软一点。</p><div className={styles.tags}><BrandTag>原创牛崽</BrandTag><BrandTag>手绘日常</BrandTag><BrandTag>温暖陪伴</BrandTag></div><div className={styles.brandActions}><BrandButton material="honey" variant="primary" disabled={checkedIn} onClick={() => { setCheckedIn(true); demo("演示打卡成功，没有写入真实签到。"); }}><Fingerprint size={18} aria-hidden="true" />{checkedIn ? "今天已来过" : "今天也来挤一挤"}</BrandButton><BrandButton material="sage" onClick={() => { setSaved(value => !value); demo(saved ? "已取消演示收藏。" : "已加入演示收藏。"); }} aria-pressed={saved}>{saved ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}{saved ? "已收藏" : "收藏这份快乐"}</BrandButton></div><small>仅为样板间演示，不调用签到或购买接口。</small></div></BrandSurface></section>

      <DayExperience settings={settings} typography={fontMode} onThemeChange={theme => setSettings(value => ({ ...value, theme }))} onTypographyChange={chooseTypography} />

      <section className={styles.tokenSummary} aria-label="设计参数摘要"><span>一套可以继续生长的基础</span><div><b>05</b> 品牌色</div><div><b>04</b> 深度等级</div><div><b>03</b> 表面材质</div><div><b>210</b> ms 过渡</div></section>
      <footer className={styles.footer}><span>三千牛棚 / BRAND SHOWROOM V1</span><Link href="/design-lab">回看原有实验 <ArrowUpRight size={13} aria-hidden="true" /></Link><span>等待人工验收 · 尚未应用到正式页面</span></footer>
    </div>
    <BrandNotification />
    {modal && <BrandModal settings={settings} typography={fontMode} onClose={closeModal}><p>把一份小小的快乐，留给今天的自己。这间样板间里的操作都只是演示，你的账号和积分不会改变。</p><label className={ui.field}>给今天的一句话<input className={ui.input} placeholder="今天，也要开开心心的。" aria-label="给今天的一句话" /></label><div className={styles.modalActions}><BrandButton variant="ghost" onClick={closeModal}>再逛一会儿</BrandButton><BrandButton material="honey" variant="primary" onClick={() => { closeModal(); showToast(); }}>收藏这份好时光</BrandButton></div></BrandModal>}
  </div>;
}

export function BrandShowroom({ initialTypography = "island" }: { initialTypography?: TypographyMode }) {
  return <CompanionToastProvider><ShowroomContent initialTypography={initialTypography} /></CompanionToastProvider>;
}
