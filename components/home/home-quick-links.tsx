"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpRight, Plus, SlidersHorizontal } from "lucide-react";
import { useHomeAccount } from "@/components/home/home-account-context";
import { HomeQuickLinksDialog } from "@/components/home/home-quick-links-dialog";
import { HomeQuickLinkIcon } from "@/components/home/home-quick-links-icon";
import {
  getQuickLinkPreset,
  normalizeQuickLinkIds,
  type HomeQuickLinkPreset,
  type HomeQuickLinkPresetId,
} from "@/lib/home-quick-links";
import { useCommunityEnabled } from "@/lib/use-community-status";
import styles from "./home-quick-links.module.css";

const XIAONIUSHU_URL = "https://xns.niu123.net";

const CUSTOM_SLOT_IDS = ["slot-2", "slot-3", "slot-4"] as const;

export function HomeQuickLinks() {
  const communityEnabled = useCommunityEnabled();
  const { state, openLogin, updateQuickLinks } = useHomeAccount();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const user = state?.user ?? null;
  const authAvailable = state?.enabled ?? false;

  const selectedIds = useMemo<HomeQuickLinkPresetId[]>(
    () => (user ? normalizeQuickLinkIds(state?.quickLinks ?? []) : []),
    [state?.quickLinks, user],
  );

  const customSlots = useMemo(
    () =>
      CUSTOM_SLOT_IDS.map((slotId, index) => {
        const presetId = selectedIds[index];
        const preset = presetId ? getQuickLinkPreset(presetId) : undefined;
        return { slotId, preset };
      }),
    [selectedIds],
  );

  function handleOpenConfig() {
    if (!user) {
      if (authAvailable) openLogin();
      return;
    }
    setSaveError("");
    setDialogOpen(true);
  }

  async function handleApply(nextIds: HomeQuickLinkPresetId[]) {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await updateQuickLinks(nextIds);
      setDialogOpen(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "保存快捷入口失败，请稍后重试。");
    } finally {
      setSaving(false);
    }
  }

  function renderPresetContent(preset: HomeQuickLinkPreset) {
    return (
      <>
        <span className={`home-quick-tile-top ${styles.slotTop}`}>
          <span className={`home-quick-art ${styles.art} ${styles.presetArt}`} aria-hidden="true">
            <HomeQuickLinkIcon icon={preset.icon} size={19} />
          </span>
          {preset.external ? (
            <ArrowUpRight
              className={`home-quick-arrow ${styles.arrow}`}
              size={14}
              aria-hidden="true"
            />
          ) : null}
        </span>
        <strong className={`home-quick-name ${styles.name}`}>{preset.label}</strong>
        <span className={`home-quick-desc ${styles.desc}`}>{preset.desc}</span>
      </>
    );
  }

  return (
    <section
      className={`home-dash-card home-dash-quick ${styles.shelf}`}
      aria-labelledby="home-quick-title"
    >
      <header className={`home-dash-section-head ${styles.head}`}>
        <div>
          <h2 id="home-quick-title" className={styles.title}>
            快捷入口
          </h2>
          <p className={`home-dash-section-sub ${styles.subtitle}`}>常用站点一键直达</p>
        </div>
        {user ? (
          <button
            type="button"
            className="home-dash-ghost-btn"
            onClick={handleOpenConfig}
            disabled={saving}
            aria-label="编辑快捷入口"
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>{saving ? "保存中…" : "编辑"}</span>
          </button>
        ) : null}
      </header>

      <div className={`home-quick-grid ${styles.grid}`}>
        {communityEnabled ? (
          <a
            href={XIAONIUSHU_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`home-quick-tile is-active ${styles.slot} ${styles.slotActive}`}
            data-quick-entry="xiaoniushu"
          >
            <span className={`home-quick-tile-top ${styles.slotTop}`}>
              <span className={`home-quick-art ${styles.art}`} aria-hidden="true">
                <Image
                  src="/images/say-note-cow.png"
                  alt=""
                  width={42}
                  height={42}
                  sizes="42px"
                />
              </span>
              <ArrowUpRight
                className={`home-quick-arrow ${styles.arrow}`}
                size={15}
                aria-hidden="true"
              />
            </span>
            <strong className={`home-quick-name ${styles.name}`}>小牛书</strong>
            <span className={`home-quick-desc ${styles.desc}`}>三千牛棚社区</span>
          </a>
        ) : (
          <div
            className={`home-quick-tile is-disabled ${styles.slot} ${styles.slotDisabled}`}
            data-quick-entry="xiaoniushu"
          >
            <span className={`home-quick-tile-top ${styles.slotTop}`}>
              <span className={`home-quick-art ${styles.art}`} aria-hidden="true">
                <Image
                  src="/images/say-note-cow.png"
                  alt=""
                  width={42}
                  height={42}
                  sizes="42px"
                />
              </span>
              <span className={`home-quick-status ${styles.status}`}>暂未开放</span>
            </span>
            <strong className={`home-quick-name ${styles.name}`}>小牛书</strong>
            <span className={`home-quick-desc ${styles.desc}`}>三千牛棚社区</span>
          </div>
        )}

        {customSlots.map(({ slotId, preset }) => {
          if (preset) {
            const tileClassName = `home-quick-tile is-active ${styles.slot} ${styles.slotActive}`;
            if (preset.external) {
              return (
                <a
                  key={slotId}
                  href={preset.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={tileClassName}
                  data-quick-entry={preset.id}
                >
                  {renderPresetContent(preset)}
                </a>
              );
            }
            return (
              <Link
                key={slotId}
                href={preset.href}
                className={tileClassName}
                data-quick-entry={preset.id}
              >
                {renderPresetContent(preset)}
              </Link>
            );
          }

          return (
            <button
              key={slotId}
              type="button"
              className={`home-quick-tile is-placeholder ${styles.slot} ${styles.slotPlaceholder} ${styles.slotButton}`}
              data-quick-placeholder={slotId}
              onClick={handleOpenConfig}
              aria-label={user ? "添加自定义快捷入口" : "登录后自定义快捷入口"}
            >
              <span className={`home-quick-plus ${styles.plus}`} aria-hidden="true">
                <Plus size={18} />
              </span>
              <strong className={`home-quick-name ${styles.name}`}>预留位置</strong>
              <span className={`home-quick-desc ${styles.desc}`}>可自定义</span>
            </button>
          );
        })}
      </div>

      {dialogOpen && user ? (
        <HomeQuickLinksDialog
          selectedIds={selectedIds}
          saving={saving}
          errorMessage={saveError}
          onApply={handleApply}
          onClose={() => {
            if (!saving) setDialogOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}
