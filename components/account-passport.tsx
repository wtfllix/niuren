"use client";

import Image from "next/image";
import { useEffect, useState, type KeyboardEvent, type TransitionEvent } from "react";
import { BadgeCheck, Camera, Plane, QrCode, UserRound } from "lucide-react";
import { AccountHonorIcon } from "@/components/account-honor-art";
import type { Honor } from "@/lib/account-honors";

type PassportState = "front" | "flipping" | "back" | "returning";

const PASSPORT_FLIP_MS = 680;
const PASSPORT_REDUCED_MOTION_MS = 190;
const DAY_IN_MS = 86_400_000;
const honorShapes = ["circle", "square", "circle", "square", "square", "circle", "square", "circle"] as const;

function joinDate(value?: string) {
  if (!value) return "待同步";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "待同步";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date).replaceAll("/", ".");
}

function shanghaiCalendarDay(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
}

function daysSinceJoining(value?: string) {
  if (!value) return 1;
  const joined = new Date(value);
  if (Number.isNaN(joined.getTime())) return 1;
  return Math.max(1, Math.floor((shanghaiCalendarDay(new Date()) - shanghaiCalendarDay(joined)) / DAY_IN_MS));
}

type AccountPassportProps = {
  email: string;
  memberName: string;
  niuAddress: string;
  honors: Honor[];
  publicNumber: number;
  joinedAt?: string;
  residentStatusLabel: string;
  avatarUrl?: string;
  onAvatarClick: () => void;
};

function PassportAvatar({ avatarUrl, sizes }: { avatarUrl?: string; sizes: string }) {
  return avatarUrl
    ? <Image src={avatarUrl} alt="用户头像" fill sizes={sizes} unoptimized />
    : <UserRound aria-label="用户头像占位" />;
}

function AvatarEditHint({ compact = false }: { compact?: boolean }) {
  return <span className={`account-avatar-edit-hint${compact ? " is-compact" : ""}`} aria-hidden="true"><Camera /><span>更换头像</span></span>;
}

export function AccountPassport({ memberName, niuAddress, honors, publicNumber, joinedAt, residentStatusLabel, avatarUrl, onAvatarClick }: AccountPassportProps) {
  const [passportState, setPassportState] = useState<PassportState>("front");
  const passportNumber = `NIU-${publicNumber}`;
  const registeredAt = joinDate(joinedAt);
  const daysInNiu123 = daysSinceJoining(joinedAt);
  const honorSlots = Array.from({ length: 8 }, (_, index) => ({
    honor: honors[index] ?? null,
    shape: honors[index]?.shape ?? honorShapes[index],
  }));

  useEffect(() => {
    if (passportState !== "flipping" && passportState !== "returning") return;
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? PASSPORT_REDUCED_MOTION_MS
      : PASSPORT_FLIP_MS + 80;
    const timer = window.setTimeout(
      () => setPassportState(passportState === "flipping" ? "back" : "front"),
      duration,
    );
    return () => window.clearTimeout(timer);
  }, [passportState]);

  function flipPassport() {
    if (passportState === "front") setPassportState("flipping");
    if (passportState === "back") setPassportState("returning");
  }

  function finishFlip(event: TransitionEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
    if (passportState === "flipping") setPassportState("back");
    if (passportState === "returning") setPassportState("front");
  }

  function handlePassportKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    flipPassport();
  }

  const detailsInteractive = passportState === "back";

  return <article className={`account-passport-experience is-${passportState}`} aria-label="三千牛棚社区通行证">
    <div
      className="passport-card account-passport-stage"
      role="button"
      tabIndex={0}
      aria-label={detailsInteractive ? "返回三千牛棚通行证封面" : "查看我的三千牛棚通行证详情"}
      aria-disabled={passportState === "flipping" || passportState === "returning"}
      onClick={flipPassport}
      onKeyDown={handlePassportKeyDown}
    >
      <div className="passport-card-inner account-passport account-passport-sheet" onTransitionEnd={finishFlip}>
        <section className="passport-back account-passport-page account-passport-face account-passport-details" aria-label="通行证背面内容页" aria-hidden={!detailsInteractive}>

      <header className="account-passport-header">
        <div className="account-passport-brand"><strong>三千牛棚 · 居住许可</strong><span>niu123.net</span></div>
        <p>因热爱而相聚<small>UNITED BY PASSION</small></p>
        <Plane aria-hidden="true" />
      </header>

      <section className="account-passport-identity">
        <button type="button" className="account-passport-avatar" aria-label="更换头像" tabIndex={detailsInteractive ? 0 : -1} onKeyDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); if (detailsInteractive) onAvatarClick(); }}>
          <PassportAvatar avatarUrl={avatarUrl} sizes="(max-width: 760px) 16vw, 145px" />
          <AvatarEditHint compact />
        </button>
        <dl>
          <div><dt>许可编号<small>NIU ID</small></dt><dd>{passportNumber}</dd></div>
          <div><dt>居民昵称<small>NICKNAME</small></dt><dd>{memberName}</dd></div>
          <div><dt>入住日期<small>MOVE-IN DATE</small></dt><dd>{registeredAt}</dd></div>
          <div><dt>居民身份<small>RESIDENT STATUS</small></dt><dd>{residentStatusLabel}</dd></div>
          <div><dt>入住时长<small>DAYS IN NIU123</small></dt><dd>{daysInNiu123} 天</dd></div>
          <div><dt>牛棚住址<small>NIU ADDRESS</small></dt><dd>{niuAddress}</dd></div>
        </dl>
      </section>

      <section className="account-passport-honors" aria-labelledby="passport-honors-title">
        <h3 id="passport-honors-title">牛棚荣誉 <small>NIU HONORS</small></h3>
        <ul className="account-passport-honor-grid">
          {honorSlots.map(({ honor, shape }, index) => {
            return <li key={honor?.id ?? `empty-honor-${index}`} className={honor ? "is-filled" : "is-empty"}>
              <span className={`account-passport-honor-mark is-${shape}${honor ? ` is-${honor.type}${honor.imageUrl ? " is-artwork" : ""}` : ""}`} aria-hidden={!honor}>
                {honor ? <AccountHonorIcon honor={honor} /> : <span>+</span>}
              </span>
              {honor ? <><strong>{honor.label}</strong><small>{honor.english}</small></> : null}
            </li>;
          })}
        </ul>
      </section>

      <footer className="account-passport-footer">
        <div className="account-passport-seal" aria-label="三千牛棚社区街道办公章"><BadgeCheck aria-hidden="true" /><span>三千牛棚<br />社区街道办</span></div>
        <div className="account-passport-qr" aria-label="社区二维码入口"><QrCode aria-hidden="true" /><span>扫码加入牛棚</span><small>SCAN TO JOIN NIU123</small></div>
        <p>每一份热爱，都值得闪闪发光。<small>COLLECT MOMENTS · GROW TOGETHER</small></p>
      </footer>
        </section>

        <div className="passport-front account-passport-page account-passport-face account-passport-cover" aria-hidden={passportState === "back"}>
          <span className="account-passport-cover-avatar" aria-hidden="true">
            <PassportAvatar avatarUrl={avatarUrl} sizes="(max-width: 760px) 47vw, 210px" />
          </span>
          <Image
            className="account-passport-cover-template"
            src="/images/account/passport-cover-4.png"
            alt=""
            width={1056}
            height={1490}
            sizes="(max-width: 760px) 100vw, 440px"
            loading="eager"
          />
        </div>
      </div>
    </div>

    <p className="account-passport-flip-hint" aria-hidden={passportState === "flipping" || passportState === "returning"}>
      {passportState === "back" || passportState === "returning" ? "点击返回通行证封面" : "点击翻面查看通行证详情"}
    </p>
    <span className="account-passport-state" role="status" aria-live="polite">
      {passportState === "flipping" ? "正在翻到通行证背面" : passportState === "returning" ? "正在翻回通行证封面" : passportState === "back" ? "通行证背面已显示" : "通行证封面已显示"}
    </span>
  </article>;
}
