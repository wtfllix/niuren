"use client";

import { FormEvent, useRef, useState } from "react";
import { Film, Send, X } from "lucide-react";

type SubmissionResponse = {
  ok?: boolean;
  pending?: boolean;
  message?: string;
  error?: string;
};

export function CinemaSubmissionComposer() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const gameNameRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [gameName, setGameName] = useState("");
  const [videoLink, setVideoLink] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);

  function show() {
    setMessage("");
    setSuccess(false);
    setOpen(true);
    dialogRef.current?.showModal();
    window.requestAnimationFrame(() => gameNameRef.current?.focus());
  }

  function close() {
    dialogRef.current?.close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !gameName.trim() || !videoLink.trim()) return;
    setSubmitting(true);
    setMessage("");
    setSuccess(false);
    try {
      const response = await fetch("/api/v1/cinema/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameName: gameName.trim(), videoLink: videoLink.trim() }),
      });
      const result = await response.json() as SubmissionResponse;
      if (!response.ok || !result.ok || !result.pending) {
        throw new Error(result.error ?? "投稿提交失败。");
      }
      setGameName("");
      setVideoLink("");
      setSuccess(true);
      setMessage(result.message ?? "投稿已提交，审核后会出现在放映厅。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "投稿提交失败，请稍后再试。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button ref={triggerRef} type="button" className="cinema-submission-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={show}>
        <Film size={17} strokeWidth={2} aria-hidden="true" />
        <span>投稿切片</span>
      </button>
      <dialog
        ref={dialogRef}
        className="cinema-submission-dialog"
        aria-labelledby="cinema-submission-title"
        onClose={() => {
          setOpen(false);
          triggerRef.current?.focus();
        }}
        onCancel={() => {
          setOpen(false);
          triggerRef.current?.focus();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <section className="cinema-submission-paper" aria-busy={submitting}>
          <header>
            <div>
              <p>NIU CINEMA · 投稿箱</p>
              <h2 id="cinema-submission-title">推荐一段直播切片</h2>
            </div>
            <button type="button" aria-label="关闭投稿窗口" onClick={close}>
              <X size={19} aria-hidden="true" />
            </button>
          </header>
          <p className="cinema-submission-lead">只填写两个字段，管理员核对后会收录到放映厅。</p>
          <form onSubmit={(event) => void submit(event)}>
            <label>
              <span>游戏名</span>
              <input
                ref={gameNameRef}
                value={gameName}
                maxLength={80}
                autoComplete="off"
                placeholder="例如：PUBG、无畏契约"
                onChange={(event) => setGameName(event.target.value)}
                disabled={submitting}
              />
            </label>
            <label>
              <span>视频链接</span>
              <input
                type="text"
                inputMode="url"
                value={videoLink}
                maxLength={1000}
                placeholder="B 站视频链接、b23.tv 短链或 BV 号"
                onChange={(event) => setVideoLink(event.target.value)}
                disabled={submitting}
              />
              <small>目前仅支持 B 站视频。</small>
            </label>
            <button type="submit" disabled={submitting || !gameName.trim() || !videoLink.trim()}>
              <Send size={15} aria-hidden="true" />
              {submitting ? "正在提交…" : "投到放映厅"}
            </button>
          </form>
          {message ? <p className={`cinema-submission-message${success ? " is-success" : ""}`} role="status">{message}</p> : null}
          <footer>请勿提交无授权、私密或与本棚无关的内容。</footer>
        </section>
      </dialog>
    </>
  );
}
