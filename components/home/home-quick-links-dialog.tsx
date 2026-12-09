"use client";

import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ExternalLink, RotateCcw, X } from "lucide-react";
import { HomeQuickLinkIcon } from "@/components/home/home-quick-links-icon";
import {
  getQuickLinkPreset,
  HOME_QUICK_LINK_CATEGORIES,
  HOME_QUICK_LINK_PRESETS,
  MAX_CUSTOM_QUICK_LINKS,
  normalizeQuickLinkIds,
  type HomeQuickLinkPresetId,
} from "@/lib/home-quick-links";
import styles from "./home-quick-links.module.css";

type HomeQuickLinksDialogProps = {
  selectedIds: readonly HomeQuickLinkPresetId[];
  saving?: boolean;
  errorMessage?: string;
  onApply: (nextIds: HomeQuickLinkPresetId[]) => void;
  onClose: () => void;
};

function sameIds(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function HomeQuickLinksDialog({
  selectedIds,
  saving = false,
  errorMessage = "",
  onApply,
  onClose,
}: HomeQuickLinksDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [workingIds, setWorkingIds] = useState<HomeQuickLinkPresetId[]>(() =>
    normalizeQuickLinkIds(selectedIds),
  );
  const [limitMessage, setLimitMessage] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      previousFocusRef.current?.focus();
    };
  }, []);

  function togglePreset(presetId: HomeQuickLinkPresetId) {
    if (saving) return;
    setLimitMessage("");
    if (workingIds.includes(presetId)) {
      setWorkingIds((current) => current.filter((id) => id !== presetId));
      return;
    }
    if (workingIds.length >= MAX_CUSTOM_QUICK_LINKS) {
      setLimitMessage(`最多选择 ${MAX_CUSTOM_QUICK_LINKS} 个快捷入口，请先取消一项再添加。`);
      return;
    }
    setWorkingIds((current) => [...current, presetId]);
  }

  function movePreset(index: number, direction: -1 | 1) {
    if (saving) return;
    const target = index + direction;
    if (target < 0 || target >= workingIds.length) return;
    setWorkingIds((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function overlayClick(event: React.MouseEvent<HTMLDialogElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    ) {
      onClose();
    }
  }

  const unchanged = sameIds(workingIds, selectedIds);

  return createPortal(
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="home-quick-dialog-title"
      onMouseDown={overlayClick}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className={styles.dialogHeader}>
        <div>
          <h2 id="home-quick-dialog-title" className={styles.dialogTitle}>
            自定义快捷入口
          </h2>
          <p className={styles.dialogSub}>左上固定为「小牛书」，其余 3 个槽位可自由挑选常用功能</p>
        </div>
        <div className={styles.dialogHeaderRight}>
          <span className={styles.dialogCounter}>
            已选 {workingIds.length} / {MAX_CUSTOM_QUICK_LINKS}
          </span>
          <button
            type="button"
            className={styles.dialogClose}
            aria-label="关闭快捷入口配置"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <section className={styles.dialogPreview} aria-label="当前自定义槽位预览">
        <div className={styles.dialogPreviewHead}>
          <span className={styles.dialogPreviewLabel}>槽位预览（2–4 号位）</span>
          {workingIds.length > 0 ? (
            <button
              type="button"
              className={styles.dialogClearBtn}
              disabled={saving}
              onClick={() => {
                setLimitMessage("");
                setWorkingIds([]);
              }}
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>清空槽位</span>
            </button>
          ) : null}
        </div>
        <div className={styles.dialogPreviewGrid}>
          {[0, 1, 2].map((slotIndex) => {
            const presetId = workingIds[slotIndex];
            const preset = presetId ? getQuickLinkPreset(presetId) : undefined;
            if (!preset) {
              return (
                <div key={`preview-empty-${slotIndex}`} className={styles.dialogPreviewEmpty}>
                  <span>槽位 {slotIndex + 2}</span>
                  <small>待添加</small>
                </div>
              );
            }
            return (
              <div key={preset.id} className={styles.dialogPreviewFilled}>
                <div className={styles.dialogPreviewMain}>
                  <span className={styles.dialogPreviewIcon}>
                    <HomeQuickLinkIcon icon={preset.icon} size={15} />
                  </span>
                  <span className={styles.dialogPreviewName}>{preset.label}</span>
                </div>
                <div className={styles.dialogPreviewActions}>
                  <button
                    type="button"
                    aria-label={`将「${preset.label}」前移`}
                    disabled={saving || slotIndex === 0}
                    onClick={() => movePreset(slotIndex, -1)}
                  >
                    <ArrowLeft size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`将「${preset.label}」后移`}
                    disabled={saving || slotIndex === workingIds.length - 1}
                    onClick={() => movePreset(slotIndex, 1)}
                  >
                    <ArrowRight size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`移除「${preset.label}」`}
                    disabled={saving}
                    onClick={() => togglePreset(presetId)}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className={styles.dialogBody}>
        {HOME_QUICK_LINK_CATEGORIES.map((category) => {
          const items = HOME_QUICK_LINK_PRESETS.filter((item) => item.category === category.id);
          return (
            <div key={category.id} className={styles.dialogGroup}>
              <h3 className={styles.dialogGroupTitle}>{category.label}</h3>
              <div className={styles.dialogOptions}>
                {items.map((preset) => {
                  const selectedIndex = workingIds.indexOf(preset.id);
                  const isSelected = selectedIndex >= 0;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`${styles.dialogOption} ${isSelected ? styles.dialogOptionSelected : ""}`}
                      aria-pressed={isSelected}
                      data-quick-option={preset.id}
                      disabled={saving}
                      onClick={() => togglePreset(preset.id)}
                    >
                      <span className={styles.dialogOptionIcon}>
                        <HomeQuickLinkIcon icon={preset.icon} size={17} />
                      </span>
                      <span className={styles.dialogOptionText}>
                        <strong className={styles.dialogOptionName}>
                          {preset.label}
                          {"external" in preset && preset.external ? (
                            <ExternalLink
                              size={11}
                              className={styles.dialogOptionExternal}
                              aria-hidden="true"
                            />
                          ) : null}
                        </strong>
                        <span className={styles.dialogOptionDesc}>{preset.desc}</span>
                      </span>
                      <span className={styles.dialogOptionCheck} aria-hidden="true">
                        {isSelected ? <Check size={13} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {limitMessage || errorMessage ? (
        <p className={styles.dialogFeedback} role="alert">
          {errorMessage || limitMessage}
        </p>
      ) : null}

      <footer className={styles.dialogFooter}>
        <button
          type="button"
          className={styles.dialogCancelBtn}
          disabled={saving}
          onClick={onClose}
        >
          取消
        </button>
        <button
          type="button"
          className={styles.dialogSaveBtn}
          disabled={saving || unchanged}
          onClick={() => onApply(workingIds)}
        >
          {saving ? "保存中…" : "保存配置"}
        </button>
      </footer>
    </dialog>,
    document.body,
  );
}
