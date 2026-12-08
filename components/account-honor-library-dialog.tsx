"use client";

import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, LockKeyhole, X } from "lucide-react";
import { AccountHonorIcon } from "@/components/account-honor-art";
import type { AccountHonorCollectionItem, Honor, HonorType } from "@/lib/account-honors";

type HonorFilter = "all" | HonorType;

type AccountHonorLibraryDialogProps = {
  availableHonors: AccountHonorCollectionItem[];
  selectedHonors: Honor[];
  maxSelections?: number;
  saving?: boolean;
  errorMessage?: string;
  onApply: (honors: Honor[]) => void;
  onClose: () => void;
};

function sameHonors(left: Honor[], right: Honor[]) {
  return left.length === right.length && left.every((honor, index) => honor.id === right[index]?.id);
}

function formatHonorDate(unlockedAt: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(unlockedAt)).replaceAll("-", ".");
}

export function AccountHonorLibraryDialog({ availableHonors, selectedHonors, maxSelections = 8, saving = false, errorMessage = "", onApply, onClose }: AccountHonorLibraryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [filter, setFilter] = useState<HonorFilter>("all");
  const [workingSelection, setWorkingSelection] = useState(() => selectedHonors.filter((honor) => availableHonors.some((entry) => entry.id === honor.id && entry.owned)).slice(0, maxSelections));
  const [limitMessage, setLimitMessage] = useState("");
  const filteredHonors = filter === "all" ? availableHonors : availableHonors.filter((honor) => honor.type === filter);

  useEffect(() => {
    const dialog = dialogRef.current;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      previousFocusRef.current?.focus();
    };
  }, []);

  function toggleHonor(honor: Honor) {
    if (!availableHonors.some((entry) => entry.id === honor.id && entry.owned)) return;
    setLimitMessage("");
    const selectedIndex = workingSelection.findIndex((entry) => entry.id === honor.id);
    if (selectedIndex >= 0) {
      setWorkingSelection((current) => current.filter((entry) => entry.id !== honor.id));
      return;
    }
    if (workingSelection.length >= maxSelections) {
      setLimitMessage(`最多展示 ${maxSelections} 个牛棚荣誉`);
      return;
    }
    setWorkingSelection((current) => [...current, honor]);
  }

  function moveHonor(index: number, direction: -1 | 1) {
    const destination = index + direction;
    if (destination < 0 || destination >= workingSelection.length) return;
    setWorkingSelection((current) => {
      const next = [...current];
      [next[index], next[destination]] = [next[destination], next[index]];
      return next;
    });
  }

  function overlayClick(event: React.MouseEvent<HTMLDialogElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
  }

  return createPortal(
    <dialog ref={dialogRef} className="account-honor-dialog" aria-labelledby="account-honor-dialog-title" onMouseDown={overlayClick} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="account-honor-dialog-header">
        <div><h2 id="account-honor-dialog-title">牛棚荣誉库</h2><small>NIU HONOR COLLECTION</small></div>
        <strong>已选 {workingSelection.length} / {maxSelections}</strong>
        <button type="button" aria-label="关闭牛棚荣誉库" onClick={onClose}><X aria-hidden="true" /></button>
      </header>

      <nav className="account-honor-filters" aria-label="荣誉分类">
        {([['all', '全部'], ['medal', '勋章'], ['sticker', '贴纸']] as const).map(([value, label]) => <button key={value} type="button" className={filter === value ? "is-active" : ""} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
      </nav>

      <div className="account-honor-library-scroll">
        <ul className="account-honor-library-grid">
          {filteredHonors.map((honor) => {
            const selectionIndex = workingSelection.findIndex((entry) => entry.id === honor.id);
            return <li key={honor.id}>
              <button type="button" className={`account-honor-library-card is-${honor.type}${honor.owned ? " is-owned" : " is-locked"}${selectionIndex >= 0 ? " is-selected" : ""}`} aria-pressed={honor.owned ? selectionIndex >= 0 : undefined} aria-disabled={!honor.owned} disabled={!honor.owned} onClick={() => toggleHonor(honor)}>
                {selectionIndex >= 0 && <span className="account-honor-order" aria-label={`展示顺序 ${selectionIndex + 1}`}>{selectionIndex + 1}</span>}
                {!honor.owned && <span className="account-honor-lock-badge"><LockKeyhole aria-hidden="true" />未解锁</span>}
                <span className={`account-honor-library-mark is-${honor.type} is-${honor.shape}${honor.imageUrl ? " is-artwork" : ""}`} aria-hidden="true">{honor.secret && !honor.owned ? <LockKeyhole /> : <AccountHonorIcon honor={honor} />}</span>
                <strong>{honor.label}</strong><small>{honor.english}</small>
                {honor.owned ? <span className="account-honor-owned-status"><Check aria-hidden="true" />已获得</span> : <span className="account-honor-unlock-description">{honor.unlockDescription}</span>}
                {!honor.owned && honor.requirements?.length ? <span className="account-honor-requirements">{honor.requirements.map((requirement) => <span key={requirement.label} className={requirement.done ? "is-done" : ""} aria-label={`${requirement.label}：${requirement.done ? "已完成" : "未完成"}`}>{requirement.done ? <Check aria-hidden="true" /> : <span className="account-honor-requirement-dot" aria-hidden="true" />}{requirement.label}</span>)}</span> : null}
                {honor.owned && honor.unlockedAt && <span className="account-honor-unlocked-at">{formatHonorDate(honor.unlockedAt)} 获得</span>}
                {!honor.owned && honor.progress && <span className="account-honor-progress"><span>{honor.progress.current} / {honor.progress.target} {honor.progress.unit}</span><span className="account-honor-progress-track"><span style={{ width: `${Math.min(100, honor.progress.current / honor.progress.target * 100)}%` }} /></span></span>}
                {honor.owned && honor.limited && <em>限定</em>}
              </button>
            </li>;
          })}
          {!filteredHonors.length && <li className="account-honor-library-empty">当前分类暂无荣誉</li>}
        </ul>
      </div>

      <section className="account-honor-selection" aria-labelledby="account-honor-selection-title">
        <header><h3 id="account-honor-selection-title">已选择</h3><span aria-live="polite">{limitMessage}</span></header>
        <ol>
          {Array.from({ length: maxSelections }, (_, index) => {
            const honor = workingSelection[index];
            return <li key={honor?.id ?? `honor-choice-${index}`} className={honor ? "is-filled" : "is-empty"}>
              <span className="account-honor-selection-number">{index + 1}</span>
              {honor ? <>
                <span className={`account-honor-selection-mark is-${honor.type} is-${honor.shape}${honor.imageUrl ? " is-artwork" : ""}`} aria-hidden="true"><AccountHonorIcon honor={honor} /></span>
                <strong>{honor.label}</strong>
                <span className="account-honor-selection-actions">
                  <button type="button" aria-label={`向前移动${honor.label}`} disabled={index === 0} onClick={() => moveHonor(index, -1)}><ArrowLeft /></button>
                  <button type="button" aria-label={`向后移动${honor.label}`} disabled={index === workingSelection.length - 1} onClick={() => moveHonor(index, 1)}><ArrowRight /></button>
                  <button type="button" aria-label={`移除${honor.label}`} onClick={() => toggleHonor(honor)}><X /></button>
                </span>
              </> : <span className="account-honor-selection-empty" aria-hidden="true">+</span>}
            </li>;
          })}
        </ol>
      </section>

      <footer className="account-honor-dialog-footer">
        {errorMessage ? <p role="alert" className="account-error account-honor-dialog-error">{errorMessage}</p> : null}
        <button type="button" className="account-secondary" disabled={saving} onClick={onClose}>取消</button>
        <button type="button" disabled={saving || sameHonors(workingSelection, selectedHonors)} onClick={() => onApply(workingSelection.filter((honor) => availableHonors.some((entry) => entry.id === honor.id && entry.owned)))}>{saving ? "正在保存…" : "应用到居住许可"}</button>
      </footer>
    </dialog>,
    document.body,
  );
}
