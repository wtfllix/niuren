"use client";

import Image from "next/image";
import { useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Check, Fingerprint, Leaf, Search } from "lucide-react";
import { BrandButton, BrandModal, BrandSurface, BrandSwitch, BrandTabs, BrandTag, BrandToast, brandStyles as ui, type BrandSettings } from "./primitives";
import { DayDropdown } from "./day-dropdown";
import { useDayToast } from "./use-day-toast";
import type { TypographyMode } from "./typography-study";
import styles from "./day-experience.module.css";

const dayTabs = ["牛棚日常", "我的勋章", "陪伴记录"];
const moreItems = ["关于牛棚", "收藏指南", "互动须知"];
const stories = [
  { type: "daily", title: "牛崽的午后放映室", description: "收集一点快乐，把普通的日子过成值得回放的片段。A little joy, every day. 2026 / 11 / 03", saved: true },
  { type: "medals", title: "初代居民的纪念勋章与一段值得珍藏很久很久的温暖相遇", description: "128 天的陪伴，24 个收藏，都是一起生活的小小证据。", saved: true },
  { type: "records", title: "一起度过的第 128 个日常 · Niupeng Days", description: "即使很普通的一天，也可以被认真记录。慢慢来，好时光一直都在。", saved: false },
];

export function DayExperience({ settings, typography, onThemeChange, onTypographyChange }: {
  settings: BrandSettings; typography: TypographyMode;
  onThemeChange: (value: BrandSettings["theme"]) => void;
  onTypographyChange: (value: TypographyMode) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [activeNav, setActiveNav] = useState("首页");
  const [menu, setMenu] = useState<string | null>(null);
  const [more, setMore] = useState("关于牛棚");
  const [tab, setTab] = useState("牛棚日常");
  const [checkedIn, setCheckedIn] = useState(false);
  const confirmed = useRef(false);
  const [days, setDays] = useState(7);
  const [modal, setModal] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const receipt = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const [category, setCategory] = useState("all");
  const [savedOnly, setSavedOnly] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const composing = useRef(false);
  const toast = useDayToast(settings.reduced);
  const results = stories.filter(item => (category === "all" || item.type === category) && (!savedOnly || item.saved) && `${item.title} ${item.description}`.toLocaleLowerCase().includes(searched.toLocaleLowerCase()));
  const closeModal = () => {
    setModal(false);
    requestAnimationFrame(() => {
      const target = opener.current?.disabled ? receipt.current : opener.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  };
  const openModal = (trigger: HTMLButtonElement) => { if (!confirmed.current) { opener.current = trigger; setModal(true); } };
  const confirm = () => {
    if (confirmed.current) return;
    confirmed.current = true;
    setCheckedIn(true); setDays(value => value + 1); closeModal(); toast.notify();
  };
  const reset = () => {
    confirmed.current = false; composing.current = false;
    setCheckedIn(false); setDays(7); setMenu(null); setActiveNav("首页"); setMore("关于牛棚");
    setTab("牛棚日常"); setQuery(""); setSearched(""); setCategory("all"); setSavedOnly(false); setEnabled(true); setError(""); toast.clear();
  };
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!enabled || composing.current) return;
    if (Array.from(query.trim()).length > 32) { setError("关键词不能超过 32 个字符，请缩短后再搜索。"); return; }
    setError(""); setSearched(query.trim());
  };

  return <section id="day-experience" className={styles.scene} aria-labelledby="day-title">
    <div className={styles.heading}><span className={styles.index}>07</span><div><h2 id="day-title">牛棚的一天 · 真实交互体验</h2><p>从走进牛棚，到收下一天的陪伴。所有操作只保留在本页。</p></div><BrandButton variant="ghost" aria-expanded={expanded} aria-controls="day-body" onClick={() => setExpanded(value => !value)}>{expanded ? "收起体验" : "继续体验"}</BrandButton></div>
    <div id="day-body" hidden={!expanded}>
      <BrandSurface elevation="raised-1" className={styles.world}>
        <div className={styles.worldHeader}><div><BrandTag tone="success"><Leaf size={13} aria-hidden="true" />NIUPENG / A DAY WITH YOU</BrandTag><h3>早安，小花园住客。</h3><p>今天也有一个熟悉的位置，留给慢慢来的你。</p></div><Image src="/companion/cow/active.png" alt="官方牛崽在键盘前陪伴你" width={1254} height={1254} sizes="112px" /></div>
        <nav className={styles.nav} aria-label="牛棚体验导航">
          <BrandButton material={activeNav === "首页" ? "forest" : "cream"} variant={activeNav === "首页" ? "primary" : "secondary"} aria-current={activeNav === "首页" ? "page" : undefined} onClick={() => setActiveNav("首页")}>首页</BrandButton>
          <DayDropdown label="互动" items={dayTabs} open={menu === "互动"} active={activeNav === "互动"} selected={tab} onOpen={value => setMenu(value ? "互动" : null)} onSelect={value => { setActiveNav("互动"); setTab(value); }} />
          <BrandButton material={activeNav === "弹幕" ? "forest" : "cream"} aria-current={activeNav === "弹幕" ? "page" : undefined} onClick={() => setActiveNav("弹幕")}>弹幕</BrandButton>
          <BrandButton material={activeNav === "工具" ? "forest" : "cream"} aria-current={activeNav === "工具" ? "page" : undefined} onClick={() => setActiveNav("工具")}>工具</BrandButton>
          <DayDropdown label="更多" items={moreItems} open={menu === "更多"} active={activeNav === "更多"} selected={more} onOpen={value => setMenu(value ? "更多" : null)} onSelect={value => { setActiveNav("更多"); setMore(value); }} />
          <BrandButton className={styles.avatar} title="住客入口" material={activeNav === "住客" ? "sage" : "cream"} aria-label="查看模拟用户小花园住客" aria-current={activeNav === "住客" ? "page" : undefined} onClick={() => setActiveNav("住客")}><Image src="/companion/cow/active.png" alt="" width={1254} height={1254} sizes="32px" /><span>住客</span></BrandButton>
        </nav>
        <p className={styles.navNote} aria-live="polite">当前：{activeNav}{activeNav === "更多" ? ` · ${more}` : ""}。这是本地导航预览，不会跳转或读取账号。</p>

        <div className={styles.dayGrid}>
          <div className={styles.checkin}>
            <span className={styles.eyebrow}>01 / 留下今天的足迹</span><h3>今天也来挤一挤。</h3><p>每一次相遇，都让陪伴多一点点。</p>
            <div className={styles.dayCount}><span>模拟连续签到</span><strong data-day-count>{days}</strong><span>天</span><BrandTag tone={checkedIn ? "success" : "neutral"}>{checkedIn ? "今天已记录" : "等待今天的相遇"}</BrandTag></div>
            <BrandButton material="honey" variant="primary" disabled={checkedIn} onClick={event => openModal(event.currentTarget)}><Fingerprint size={18} aria-hidden="true" />{checkedIn ? "今日已签到" : "签到，记录今天"}</BrandButton>
            <div className={styles.smallActions}><BrandButton ref={receipt} variant="ghost" disabled={!checkedIn} onClick={toast.notify}>查看签到提示</BrandButton><BrandButton variant="ghost" onClick={reset}>重置这一天</BrandButton></div>
          </div>
          <div className={styles.tabsArea}><span className={styles.eyebrow}>02 / 翻到喜欢的那一页</span><h3>在这里，慢慢收藏。</h3><BrandTabs value={tab} onChange={setTab} label="牛棚一天的内容" items={dayTabs.map((label, index) => ({ id: label, label, content: <div className={styles.tabStory}><BrandTag tone="success">{index === 0 ? "牛棚日常" : index === 1 ? "原创收藏" : "一起长大"}</BrandTag><h4>{index === 0 ? "把普通的一天，也过得柔软一点。" : index === 1 ? "初代居民 · 一起安家的小小纪念。" : "Good days together · 128 天的相遇。"}</h4><p>{index === 0 ? "收集一点快乐，把普通的日子过成值得回放的片段。今天不赶时间，就和牛崽在牛棚坐一坐，看看花开，也聊聊那些很小却值得记住的事情。" : index === 1 ? "这枚原创勋章记录第一次相遇。文字很长的时候，也应当自然换行，不遮住标签，不挤掉操作入口。共 24 个珍藏片段。" : `模拟连续签到 ${days} 天。陪伴记录保留每一个被认真对待的日常，切换标签和视觉后，今天的状态仍然在这里。`}</p></div> }))} /></div>
        </div>

        <div className={styles.searchArea}><div className={styles.searchHeading}><div><span className={styles.eyebrow}>03 / 找到心里的小片段</span><h3>在牛棚里找一找。</h3></div><BrandSwitch label="启用搜索" checked={enabled} onChange={setEnabled} /></div>
          <form onSubmit={search} noValidate><fieldset disabled={!enabled} className={styles.fields}><legend className={styles.srOnly}>本地内容搜索</legend><label className={ui.field}>搜索关键词<input className={ui.input} type="search" value={query} aria-label="搜索牛棚内容" aria-invalid={Boolean(error)} aria-describedby={error ? "day-search-help day-search-error" : "day-search-help"} placeholder="试试：午后、勋章、128" onChange={event => { setQuery(event.target.value); setError(""); }} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onKeyDown={event => { if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault(); }} /></label><label className={ui.field}>内容类型<select className={ui.select} value={category} onChange={event => setCategory(event.target.value)} aria-label="体验内容类型"><option value="all">全部内容</option><option value="daily">牛棚日常</option><option value="medals">我的勋章</option><option value="records">陪伴记录</option></select></label><BrandButton type="submit" material="sage" disabled={!enabled}><Search size={16} aria-hidden="true" />搜索片段</BrandButton><label className={`${ui.checkLabel} ${styles.savedOnly}`}><input type="checkbox" checked={savedOnly} onChange={event => setSavedOnly(event.target.checked)} />只看已收藏</label></fieldset></form>
          <p id="day-search-help" className={styles.help}>支持中文、English 与数字混排，最多 32 个字符。中文输入组合期间不会提交。</p>
          {error && <p id="day-search-error" role="alert" className={styles.error}>{error}</p>}
          <p className={styles.resultCount} role="status">{enabled ? `找到 ${results.length} 个片段${searched ? ` · 关键词：${searched}` : ""}` : "搜索已停用，输入内容仍保留。"}</p>
          <ul className={styles.results}>{results.map(item => <li key={item.type}><span className={styles.resultMark}><Leaf size={17} aria-hidden="true" /></span><div><h4>{item.title}</h4><p>{item.description}</p></div>{item.saved && <BrandTag>已收藏</BrandTag>}</li>)}</ul>
        </div>
      </BrandSurface>

      <BrandSurface elevation="raised-1" className={styles.overview} aria-labelledby="day-overview-title"><div className={styles.overviewHeading}><div><span className={styles.eyebrow}>REVIEW / 当前操作状态</span><h3 id="day-overview-title">验收总览</h3></div><a href="#buttons">查看主按钮三种状态 <ArrowUpRight size={14} aria-hidden="true" /></a></div>
        <div className={styles.compare}><div role="group" aria-label="体验视觉对比"><BrandButton material="cream" aria-pressed={settings.theme === "current"} onClick={() => onThemeChange("current")}>Current 视觉</BrandButton><BrandButton material="sage" aria-pressed={settings.theme === "brand"} onClick={() => onThemeChange("brand")}>Brand V1 视觉</BrandButton></div><div role="group" aria-label="体验字体对比"><BrandButton variant="ghost" aria-pressed={typography === "current"} onClick={() => onTypographyChange("current")}>Current 字体对比</BrandButton><BrandButton variant="ghost" aria-pressed={typography === "island"} onClick={() => onTypographyChange("island")}>Island 字体对比</BrandButton></div></div>
        <dl className={styles.reviewGrid}><div><dt>视觉与字体</dt><dd>{settings.theme === "brand" ? "Brand V1" : "Current"} / {typography === "island" ? "Island" : "Current"}</dd></div><div><dt>菜单</dt><dd>{menu ? `${menu} · 已展开` : "已收起"}</dd></div><div><dt>确认弹窗</dt><dd>{modal ? "确认中" : checkedIn ? "签到已确认" : "等待签到"}</dd></div><div><dt>通知</dt><dd>{toast.snapshot.toast ? "提示显示中" : "暂无提示"}</dd></div><div><dt>内容标签</dt><dd>{tab}</dd></div><div><dt>本地数据</dt><dd>{days} 天 / {results.length} 个片段</dd></div></dl>
        <p className={styles.help}>这里显示实际操作状态，不是自动测试结论。立体强度与减少动画沿用页面上方控制；字体对比不更改颜色和字号。</p>
      </BrandSurface>
    </div>
    <div className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">{toast.snapshot.toast?.message ?? ""}</div>
    {toast.snapshot.toast && <BrandToast title="今天，又多了一天陪伴" message={toast.snapshot.toast.message} phase={toast.snapshot.phase} announce={false} onClose={() => { toast.dismiss(); receipt.current?.focus({ preventScroll: true }); }} />}
    {modal && <BrandModal title="今天也来牛棚啦！" settings={settings} typography={typography} onClose={closeModal}><p>记录今天的相遇，让陪伴一点点积累。</p><div className={styles.confirmCount}><Leaf size={21} aria-hidden="true" /><span>模拟连续签到 <b>{days}</b> 天，确认后变为 <b>{days + 1}</b> 天。</span></div><p className={styles.help}>这是本地演示，不会改变账号、积分或真实签到。</p><div className={styles.modalActions}><BrandButton variant="ghost" onClick={closeModal}>取消</BrandButton><BrandButton material="honey" variant="primary" onClick={confirm}><Check size={17} aria-hidden="true" />确认签到</BrandButton></div></BrandModal>}
  </section>;
}
