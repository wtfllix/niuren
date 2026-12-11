"use client";

import Image from "next/image";
import { Inter, Noto_Sans_SC, Noto_Serif_SC } from "next/font/google";
import { useEffect, useId, useState, type KeyboardEvent, type Ref, type TransitionEvent } from "react";
import { Badge, CalendarDays, Camera, Clock3, House, IdCard, UserRound } from "lucide-react";
import { AccountHonorIcon } from "@/components/account-honor-art";
import type { Honor } from "@/lib/account-honors";

type PassportState = "front" | "flipping" | "back" | "returning";

const PASSPORT_FLIP_MS = 680;
const PASSPORT_REDUCED_MOTION_MS = 190;
const DAY_IN_MS = 86_400_000;
const honorShapes = ["circle", "square", "circle", "square", "square", "circle", "square", "circle"] as const;
const permitDisplayFont = Noto_Serif_SC({ variable: "--permit-font-display", display: "swap", preload: false });
const permitUiFont = Noto_Sans_SC({ variable: "--permit-font-ui", display: "swap", preload: false });
const permitLatinFont = Inter({ variable: "--permit-font-latin", subsets: ["latin"], display: "swap" });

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
  staticPages?: boolean;
  frontPageRef?: Ref<HTMLDivElement>;
  backPageRef?: Ref<HTMLElement>;
};

function PassportAvatar({ avatarUrl, sizes }: { avatarUrl?: string; sizes: string }) {
  return avatarUrl
    ? <Image src={avatarUrl} alt="用户头像" fill sizes={sizes} unoptimized />
    : <UserRound aria-label="用户头像占位" />;
}

function AvatarEditHint({ compact = false }: { compact?: boolean }) {
  return <span className={`account-avatar-edit-hint${compact ? " is-compact" : ""}`} aria-hidden="true"><Camera /><span>更换头像</span></span>;
}

export function AccountPassport({ memberName, niuAddress, honors, publicNumber, joinedAt, residentStatusLabel, avatarUrl, onAvatarClick, staticPages = false, frontPageRef, backPageRef }: AccountPassportProps) {
  const [passportState, setPassportState] = useState<PassportState>("front");
  const honorsTitleId = `passport-honors-title-${useId()}`;
  const passportNumber = `NIU-${publicNumber}`;
  const registeredAt = joinDate(joinedAt);
  const daysInNiu123 = daysSinceJoining(joinedAt);
  const identityFields = [
    { label: "许可编号", labelEn: "NIU ID", icon: IdCard, value: passportNumber, valueClass: "permit-value-primary permit-value-number" },
    { label: "居民昵称", labelEn: "NICKNAME", icon: UserRound, value: memberName, valueClass: "permit-value-text" },
    { label: "入住日期", labelEn: "MOVE-IN DATE", icon: CalendarDays, value: registeredAt, valueClass: "permit-value-secondary permit-value-number" },
    { label: "居民身份", labelEn: "RESIDENT STATUS", icon: Badge, value: residentStatusLabel, valueClass: "permit-value-text" },
    { label: "入住时长", labelEn: "DAYS IN NIU123", icon: Clock3, value: `${daysInNiu123} 天`, valueClass: "permit-value-secondary permit-value-number" },
    { label: "牛棚住址", labelEn: "NIU ADDRESS", icon: House, value: niuAddress, valueClass: "permit-value-text" },
  ];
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

  return <article className={`account-passport-experience${staticPages ? " is-static-pages" : ` is-${passportState}`} ${permitDisplayFont.variable} ${permitUiFont.variable} ${permitLatinFont.variable}`} aria-label="三千牛棚社区通行证">
    <div
      className="passport-card account-passport-stage"
      {...(staticPages ? {} : {
        role: "button",
        tabIndex: 0,
        "aria-label": detailsInteractive ? "返回三千牛棚通行证封面" : "查看我的三千牛棚通行证详情",
        "aria-disabled": passportState === "flipping" || passportState === "returning",
        onClick: flipPassport,
        onKeyDown: handlePassportKeyDown,
      })}
    >
      <div className="passport-card-inner account-passport account-passport-sheet" onTransitionEnd={finishFlip}>
        <section ref={backPageRef} data-permit-page={staticPages ? "true" : undefined} className="passport-back account-passport-page account-passport-face account-passport-details" aria-label="通行证背面内容页" aria-hidden={staticPages ? false : !detailsInteractive}>

      <header className="account-passport-header">
        <div className="account-passport-brand"><strong>三千牛棚 · 居住许可</strong><span>niu123.net</span></div>
        <p>因热爱而相聚<small>UNITED BY PASSION</small></p>
        <House aria-hidden="true" />
      </header>

      <section className="account-passport-identity">
        <button type="button" className="account-passport-avatar" aria-label="更换头像" tabIndex={detailsInteractive ? 0 : -1} onKeyDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); if (detailsInteractive) onAvatarClick(); }}>
          <PassportAvatar avatarUrl={avatarUrl} sizes="(max-width: 760px) 16vw, 145px" />
          <AvatarEditHint compact />
        </button>
        <dl>
          {identityFields.map(({ label, labelEn, icon: Icon, value, valueClass }) => <div key={label}>
            <dt className="permit-info-label">
              <Icon className="permit-info-icon" size={12} strokeWidth={1.6} aria-hidden="true" />
              <span className="permit-info-label-text"><span>{label}</span>{labelEn ? <small>{labelEn}</small> : null}</span>
            </dt>
            <dd className={`permit-value ${valueClass}`}>{value}</dd>
          </div>)}
        </dl>
      </section>

      <section className="account-passport-honors" aria-labelledby={honorsTitleId}>
        <h3 id={honorsTitleId}>牛棚荣誉 <small>NIU HONORS</small></h3>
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
        <div className="account-passport-seal"><Image src="/images/account/stamp-web-v1.webp" alt="三千牛棚社区正式居住徽章" fill sizes="(max-width: 760px) 42px, 56px" /></div>
        <div className="account-passport-qr"><div className="account-passport-qr-frame"><Image src="/images/account/qrcode-web-v1.webp" alt="加入三千牛棚的二维码" width={400} height={400} unoptimized /></div><span>扫码加入牛棚</span><small>SCAN TO JOIN NIU123</small></div>
        <p>牛棚有你，更加美好！<small>NiuPeng Is Better with You.</small></p>
      </footer>
        </section>

        <div ref={frontPageRef} data-cover-page={staticPages ? "true" : undefined} className="passport-front account-passport-page account-passport-face account-passport-cover" aria-hidden={passportState === "back"}>
          <span className="account-passport-cover-avatar" aria-hidden="true">
            <PassportAvatar avatarUrl={avatarUrl} sizes="(max-width: 760px) 47vw, 210px" />
          </span>
          <Image
            className="account-passport-cover-template"
            src="/images/account/passport-cover-4-web-v1.webp"
            alt=""
            width={1056}
            height={1490}
            sizes="(max-width: 760px) 100vw, 440px"
            loading="eager"
          />
        </div>
      </div>
    </div>

    {!staticPages && <p className="account-passport-flip-hint" aria-hidden={passportState === "flipping" || passportState === "returning"}>
      {passportState === "back" || passportState === "returning" ? "点击返回通行证封面" : "点击翻面查看通行证详情"}
    </p>}
    {!staticPages && <span className="account-passport-state" role="status" aria-live="polite">
      {passportState === "flipping" ? "正在翻到通行证背面" : passportState === "returning" ? "正在翻回通行证封面" : passportState === "back" ? "通行证背面已显示" : "通行证封面已显示"}
    </span>}
  </article>;
}
