"use client";

import Image from "next/image";
import { useMemo, useState, type CSSProperties } from "react";
import { LogIn, RefreshCw, SlidersHorizontal } from "lucide-react";
import { AccountHonorIcon } from "@/components/account-honor-art";
import { AccountHonorLibraryDialog } from "@/components/account-honor-library-dialog";
import { useHomeAccount } from "@/components/home/home-account-context";
import {
  formatHonorDate,
  type AccountHonorCollectionItem,
  type Honor,
} from "@/lib/account-honors";

const MAX_PASSPORT_HONORS = 8;

const SLOT_TILTS = [-2.1, 1.5, -1.4, 2.0, 1.7, -1.9, 1.4, -1.6] as const;

const GUEST_SAMPLE_HONORS = [
  {
    id: "sample_resident",
    label: "正式入住",
    imageUrl: "/images/account/honors/first_resident-web-v1.webp",
  },
  {
    id: "sample_checkin_100",
    label: "百日相伴",
    imageUrl: "/images/account/honors/checkin_100-web-v1.webp",
  },
  {
    id: "sample_checkin_365",
    label: "一年同行",
    imageUrl: "/images/account/honors/checkin_365-web-v1.webp",
  },
] as const;

function slotStyle(index: number): CSSProperties {
  return {
    "--slot-tilt": `${SLOT_TILTS[index]}deg`,
  } as CSSProperties;
}

export function HomeHonorsCard() {
  const {
    loading,
    error: accountError,
    state,
    openLogin,
    refreshAccount,
    updateHonorDisplay,
  } = useHomeAccount();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const user = state?.user ?? null;
  const authAvailable = state?.enabled ?? false;
  const honors = state?.honors;
  const isConfirmedGuest = !loading && !accountError && !user;
  const isAccountError = !loading && Boolean(accountError) && !user;

  // 完整通行证展示列表（最多 8 枚，按居住许可保存顺序，去重且仅保留有效已获得荣誉）
  const passportDisplayedHonors = useMemo<AccountHonorCollectionItem[]>(() => {
    if (!honors) return [];
    const collectionById = new Map(honors.collection.map((item) => [item.id, item]));
    const seen = new Set<string>();
    const result: AccountHonorCollectionItem[] = [];
    for (const id of honors.display) {
      if (seen.has(id)) continue;
      const item = collectionById.get(id);
      if (!item || !item.owned) continue;
      seen.add(id);
      result.push(item);
      if (result.length >= MAX_PASSPORT_HONORS) break;
    }
    return result;
  }, [honors]);

  const ownedCount = honors?.owned.length ?? 0;

  async function handleApply(nextHonors: Honor[]) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await updateHonorDisplay(nextHonors.map((item) => item.id));
      setLibraryOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存荣誉展示失败，请稍后重试。");
    } finally {
      setSaving(false);
    }
  }

  const boardMode = loading
    ? "loading"
    : user
      ? "logged-in"
      : isAccountError
        ? "error"
        : "guest";

  return (
    <section className="home-dash-honors" aria-labelledby="home-honors-title">
      <div
        className={`home-honors-board${loading ? " is-loading" : ""}${isConfirmedGuest ? " is-guest" : ""}`}
        data-honors-mode={boardMode}
        data-honors-sample={isConfirmedGuest ? "true" : undefined}
        aria-busy={loading || undefined}
      >
        <div className="home-honors-board-frame" aria-hidden="true" />

        <header className="home-honors-head">
          <div className="home-honors-head-text">
            <h2 id="home-honors-title">牛棚荣誉</h2>
            <p className="home-honors-sub">
              {user ? (
                <>
                  <span>与通行证同步</span>
                  <span aria-hidden="true"> · </span>
                  <span className="home-honors-count">已获 {ownedCount} 枚</span>
                </>
              ) : (
                "专属勋章与纪念贴纸"
              )}
            </p>
          </div>
          {user && honors ? (
            <button
              type="button"
              className="home-dash-ghost-btn home-honors-edit-btn"
              onClick={() => {
                setError("");
                setLibraryOpen(true);
              }}
              disabled={saving}
              aria-label="编辑展示荣誉"
            >
              <SlidersHorizontal size={12} aria-hidden="true" />
              <span>{saving ? "保存中…" : "编辑"}</span>
            </button>
          ) : isConfirmedGuest ? (
            <span className="home-honors-sample-tag">荣誉示意</span>
          ) : null}
        </header>

        {loading ? (
          <ul className="home-honors-slots is-skeleton" aria-hidden="true">
            {SLOT_TILTS.map((_, index) => (
              <li
                key={`skeleton-${index}`}
                className="home-honor-slot is-skeleton"
                data-slot-index={index}
                style={slotStyle(index)}
              >
                <span className="home-honor-slot-skeleton" />
              </li>
            ))}
          </ul>
        ) : isConfirmedGuest ? (
          <ul
            className="home-honors-slots is-sample"
            aria-label="牛棚荣誉示意（登录后可解锁个人勋章）"
          >
            {SLOT_TILTS.map((_, index) => {
              const sample = GUEST_SAMPLE_HONORS[index];
              if (!sample) {
                return (
                  <li
                    key={`guest-empty-${index}`}
                    className="home-honor-slot is-empty"
                    data-slot-index={index}
                    style={slotStyle(index)}
                    aria-hidden="true"
                  >
                    <span className="home-honor-slot-placeholder" />
                  </li>
                );
              }
              return (
                <li
                  key={sample.id}
                  className="home-honor-slot is-filled is-sample"
                  data-slot-index={index}
                  data-honor-id={sample.id}
                  style={slotStyle(index)}
                  title={`${sample.label}（荣誉示意）`}
                  aria-label={`${sample.label}（荣誉示意）`}
                >
                  <span className="home-honor-sticker is-artwork" aria-hidden="true">
                    <Image
                      className="account-honor-image"
                      src={sample.imageUrl}
                      alt=""
                      width={160}
                      height={160}
                      sizes="(max-width: 820px) 120px, 96px"
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        ) : isAccountError ? (
          <ul className="home-honors-slots is-error" aria-label="暂时无法读取牛棚荣誉">
            {SLOT_TILTS.map((_, index) => (
              <li
                key={`error-empty-${index}`}
                className="home-honor-slot is-empty"
                data-slot-index={index}
                style={slotStyle(index)}
                aria-hidden="true"
              >
                <span className="home-honor-slot-placeholder" />
              </li>
            ))}
          </ul>
        ) : (
          <ul
            className="home-honors-slots"
            aria-label={
              passportDisplayedHonors.length > 0
                ? `已展示的牛棚荣誉（${passportDisplayedHonors.length} / ${MAX_PASSPORT_HONORS}）`
                : "空白牛棚荣誉贴纸板（未选择展示荣誉）"
            }
          >
            {SLOT_TILTS.map((_, index) => {
              const honor = passportDisplayedHonors[index];
              if (!honor) {
                return (
                  <li
                    key={`empty-${index}`}
                    className="home-honor-slot is-empty"
                    data-slot-index={index}
                    style={slotStyle(index)}
                    aria-hidden="true"
                  >
                    <span className="home-honor-slot-placeholder" />
                  </li>
                );
              }
              const dateLabel = formatHonorDate(honor.unlockedAt);
              const accessibleName = dateLabel
                ? `${honor.label}，获得于 ${dateLabel}`
                : honor.label;
              const tooltipText = dateLabel
                ? `${honor.label} · ${dateLabel}`
                : honor.label;
              return (
                <li
                  key={honor.id}
                  className="home-honor-slot is-filled"
                  data-slot-index={index}
                  data-honor-id={honor.id}
                  style={slotStyle(index)}
                  title={tooltipText}
                  aria-label={accessibleName}
                >
                  <span
                    className={`home-honor-sticker is-${honor.type} is-${honor.shape}${honor.imageUrl ? " is-artwork" : " is-fallback"}`}
                    aria-hidden="true"
                  >
                    <AccountHonorIcon honor={honor} sizes="(max-width: 820px) 120px, 96px" />
                  </span>
                  {dateLabel ? (
                    <time
                      className="home-honor-slot-date"
                      dateTime={honor.unlockedAt ?? undefined}
                    >
                      {dateLabel}
                    </time>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {isConfirmedGuest ? (
          <div className="home-honors-guest-foot">
            <p>登录后展示真实勋章</p>
            {authAvailable ? (
              <button
                type="button"
                className="home-dash-ghost-btn home-honors-action-btn"
                onClick={openLogin}
              >
                <LogIn size={12} aria-hidden="true" />
                <span>登录解锁</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {isAccountError ? (
          <div className="home-honors-guest-foot is-error">
            <p role="status">荣誉状态读取失败</p>
            <button
              type="button"
              className="home-dash-ghost-btn home-honors-action-btn"
              onClick={() => {
                void refreshAccount();
              }}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>重试</span>
            </button>
          </div>
        ) : null}

        {error && !libraryOpen ? (
          <p role="alert" className="home-honors-error">
            {error}
          </p>
        ) : null}
      </div>

      {libraryOpen && honors ? (
        <AccountHonorLibraryDialog
          availableHonors={honors.collection}
          selectedHonors={passportDisplayedHonors}
          maxSelections={MAX_PASSPORT_HONORS}
          saving={saving}
          errorMessage={error}
          onApply={(next) => {
            void handleApply(next);
          }}
          onClose={() => {
            if (saving) return;
            setError("");
            setLibraryOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}
