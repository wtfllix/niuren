"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { LogIn, SlidersHorizontal } from "lucide-react";
import { AccountHonorIcon } from "@/components/account-honor-art";
import { AccountHonorLibraryDialog } from "@/components/account-honor-library-dialog";
import { useHomeAccount } from "@/components/home/home-account-context";
import type { AccountHonorCollectionItem, Honor } from "@/lib/account-honors";

const MAX_PASSPORT_HONORS = 8;
const MAX_HOME_VISIBLE_HONORS = 3;

const GUEST_SAMPLE_HONORS = [
  {
    id: "sample_resident",
    label: "正式入住",
    imageUrl: "/images/account/honors/first_resident.png",
  },
  {
    id: "sample_checkin_100",
    label: "百日相伴",
    imageUrl: "/images/account/honors/checkin_100.png",
  },
  {
    id: "sample_checkin_365",
    label: "一年同行",
    imageUrl: "/images/account/honors/checkin_365.png",
  },
] as const;

export function HomeHonorsCard() {
  const { loading, state, openLogin, updateHonorDisplay } = useHomeAccount();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const user = state?.user ?? null;
  const authAvailable = state?.enabled ?? false;
  const honors = state?.honors;

  // 完整通行证展示列表（最多 8 枚，编辑弹窗保持与个人护照一致）
  const passportDisplayedHonors = useMemo<AccountHonorCollectionItem[]>(() => {
    if (!honors) return [];
    const collectionById = new Map(honors.collection.map((item) => [item.id, item]));
    return honors.display
      .map((id) => collectionById.get(id))
      .filter((item): item is AccountHonorCollectionItem => Boolean(item && item.owned))
      .slice(0, MAX_PASSPORT_HONORS);
  }, [honors]);

  // 首页展示横向最多 3 枚，不改变个人护照原有数量限制或保存逻辑
  const homeVisibleHonors = useMemo(
    () => passportDisplayedHonors.slice(0, MAX_HOME_VISIBLE_HONORS),
    [passportDisplayedHonors],
  );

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

  return (
    <section className="home-dash-card home-dash-honors" aria-labelledby="home-honors-title">
      <header className="home-dash-section-head">
        <div>
          <h2 id="home-honors-title">牛棚荣誉</h2>
          <p className="home-dash-section-sub">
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
            className="home-dash-ghost-btn"
            onClick={() => {
              setError("");
              setLibraryOpen(true);
            }}
            disabled={saving}
            aria-label="编辑展示荣誉"
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>{saving ? "保存中…" : "编辑"}</span>
          </button>
        ) : !user ? (
          <span className="home-honors-sample-tag">荣誉示意</span>
        ) : null}
      </header>

      {loading ? (
        <div className="home-honors-skeleton" aria-busy="true" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : !user ? (
        <div className="home-honors-guest" data-honors-sample="true">
          <ul className="home-honors-grid is-sample" aria-label="牛棚荣誉示意（登录后可解锁个人勋章）">
            {GUEST_SAMPLE_HONORS.map((sample) => (
              <li key={sample.id} className="home-honor-item is-sample">
                <span className="home-honor-badge is-circle is-artwork" aria-hidden="true">
                  <Image
                    className="account-honor-image"
                    src={sample.imageUrl}
                    alt=""
                    width={96}
                    height={96}
                    sizes="52px"
                  />
                </span>
                <strong className="home-honor-label">{sample.label}</strong>
              </li>
            ))}
          </ul>
          <div className="home-honors-guest-foot">
            <p>以上为荣誉示意，登录后展示你的真实勋章。</p>
            {authAvailable ? (
              <button
                type="button"
                className="home-dash-ghost-btn"
                onClick={openLogin}
              >
                <LogIn size={13} aria-hidden="true" />
                <span>登录解锁</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : homeVisibleHonors.length > 0 ? (
        <ul className="home-honors-grid" aria-label="已展示的牛棚荣誉">
          {homeVisibleHonors.map((honor) => (
            <li key={honor.id} className="home-honor-item">
              <span
                className={`home-honor-badge is-${honor.type} is-${honor.shape}${honor.imageUrl ? " is-artwork" : ""}`}
                aria-hidden="true"
              >
                <AccountHonorIcon honor={honor} />
              </span>
              <strong className="home-honor-label">{honor.label}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <div className="home-honors-empty">
          <p>
            {ownedCount > 0
              ? "你已获得牛棚荣誉，点击右上角「编辑」挑选最多 3 枚展示在首页。"
              : "参与每日打卡或户外行程互动，即可解锁你的第一枚牛棚荣誉。"}
          </p>
          {ownedCount > 0 && honors ? (
            <button
              type="button"
              className="home-dash-secondary-btn"
              onClick={() => {
                setError("");
                setLibraryOpen(true);
              }}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>挑选展示荣誉</span>
            </button>
          ) : null}
        </div>
      )}

      {error && !libraryOpen ? (
        <p role="alert" className="home-honors-error">
          {error}
        </p>
      ) : null}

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
