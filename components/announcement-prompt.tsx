"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { MODAL_PRIORITY, useModalPriority } from "@/lib/modal-priority";

type CurrentAnnouncement = {
  id: string;
  title: string;
  content: string;
  imageUrl: string | null;
  imageAlt: string | null;
  version: number;
  requireAcknowledgement: boolean;
};

function AnnouncementDialog({ announcement, onAcknowledged }: { announcement: CurrentAnnouncement; onAcknowledged: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  async function acknowledge() {
    if (confirming) return;
    setConfirming(true);
    setError("");
    try {
      const response = await fetch(`/api/announcements/${announcement.id}/acknowledge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: announcement.version }),
      });
      if (!response.ok) throw new Error("acknowledgement failed");
      onAcknowledged();
    } catch {
      setError("确认失败，请稍后重试。");
      setConfirming(false);
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      className="announcement-dialog"
      aria-labelledby="announcement-dialog-title"
      aria-describedby="announcement-dialog-content"
      onCancel={(event) => event.preventDefault()}
    >
      <div className="announcement-dialog-shell">
        <div className="announcement-dialog-header"><span aria-hidden="true">🐮</span><strong>牛棚公告</strong><small>NIUREN NOTICE</small></div>
        <section className="announcement-dialog-content" id="announcement-dialog-content">
          <h2 id="announcement-dialog-title">{announcement.title}</h2>
          {announcement.imageUrl && !imageFailed ? (
            <div className="announcement-dialog-media">
              {/* eslint-disable-next-line @next/next/no-img-element -- URLs are validated local announcement assets. */}
              <img src={announcement.imageUrl} alt={announcement.imageAlt ?? ""} onError={() => setImageFailed(true)} />
            </div>
          ) : null}
          <p>{announcement.content}</p>
        </section>
        <footer className="announcement-dialog-actions">
          {error ? <p role="alert">{error}</p> : null}
          <button type="button" disabled={confirming} onClick={() => void acknowledge()}>{confirming ? "正在确认…" : "我知道了"}</button>
        </footer>
      </div>
    </dialog>,
    document.body,
  );
}

export function AnnouncementPrompt() {
  const pathname = usePathname();
  const [announcement, setAnnouncement] = useState<CurrentAnnouncement | null>(null);
  const disabled = pathname.startsWith("/manage") || pathname.startsWith("/danmu/studio") || pathname === "/companion" || pathname === "/design-lab" || pathname.startsWith("/design-lab/");
  const visible = useModalPriority(MODAL_PRIORITY.announcement, Boolean(announcement) && !disabled);

  useEffect(() => {
    if (disabled) return;
    const controller = new AbortController();
    void fetch("/api/announcements/current", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return null;
        return await response.json() as { announcement: CurrentAnnouncement | null };
      })
      .then((payload) => { if (!controller.signal.aborted && payload?.announcement) setAnnouncement(payload.announcement); })
      .catch(() => {});
    return () => controller.abort();
  }, [pathname, disabled]);

  return announcement && visible ? <AnnouncementDialog announcement={announcement} onAcknowledged={() => setAnnouncement(null)} /> : null;
}
