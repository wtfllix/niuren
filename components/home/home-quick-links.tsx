"use client";

import Image from "next/image";
import { ArrowUpRight, Plus } from "lucide-react";
import { useCommunityEnabled } from "@/lib/use-community-status";

const XIAONIUSHU_URL = "https://xns.niu123.net";

const PLACEHOLDER_SLOTS = [
  { id: "slot-2", label: "预留位置", hint: "可自定义" },
  { id: "slot-3", label: "预留位置", hint: "可自定义" },
  { id: "slot-4", label: "预留位置", hint: "可自定义" },
] as const;

export function HomeQuickLinks() {
  const communityEnabled = useCommunityEnabled();

  return (
    <section className="home-dash-card home-dash-quick" aria-labelledby="home-quick-title">
      <header className="home-dash-section-head">
        <div>
          <h2 id="home-quick-title">快捷入口</h2>
          <p className="home-dash-section-sub">常用站点一键直达</p>
        </div>
      </header>

      <div className="home-quick-grid">
        {communityEnabled ? (
          <a
            href={XIAONIUSHU_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="home-quick-tile is-active"
            data-quick-entry="xiaoniushu"
          >
            <span className="home-quick-tile-top">
              <span className="home-quick-art" aria-hidden="true">
                <Image
                  src="/images/say-note-cow.png"
                  alt=""
                  width={42}
                  height={42}
                  sizes="42px"
                />
              </span>
              <ArrowUpRight className="home-quick-arrow" size={15} aria-hidden="true" />
            </span>
            <strong className="home-quick-name">小牛书</strong>
            <span className="home-quick-desc">三千牛棚社区</span>
          </a>
        ) : (
          <div
            className="home-quick-tile is-disabled"
            data-quick-entry="xiaoniushu"
          >
            <span className="home-quick-tile-top">
              <span className="home-quick-art" aria-hidden="true">
                <Image
                  src="/images/say-note-cow.png"
                  alt=""
                  width={42}
                  height={42}
                  sizes="42px"
                />
              </span>
              <span className="home-quick-status">暂未开放</span>
            </span>
            <strong className="home-quick-name">小牛书</strong>
            <span className="home-quick-desc">三千牛棚社区</span>
          </div>
        )}

        {PLACEHOLDER_SLOTS.map((slot) => (
          <div
            key={slot.id}
            className="home-quick-tile is-placeholder"
            data-quick-placeholder={slot.id}
          >
            <span className="home-quick-plus" aria-hidden="true">
              <Plus size={18} />
            </span>
            <strong className="home-quick-name">{slot.label}</strong>
            <span className="home-quick-desc">{slot.hint}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
