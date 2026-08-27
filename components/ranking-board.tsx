"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { copy } from "@/lib/copy";
import {
  createRankingState,
  moveRankingItem,
  normalizeRankingState,
  rankingTiers,
  type RankingState,
  type RankingZoneId,
} from "@/lib/ranking";
import { copyRankingPoster, generateRankingPoster } from "@/lib/ranking-poster";
import { registerAndGetVisitorCount } from "@/lib/visitor-client";
import type { PersonSummary } from "@/lib/types";

const STORAGE_KEY = "niuren-ranking-v1";

type SharePreview = {
  blob: Blob;
  height: number;
  url: string;
  width: number;
};

type ShareMode = "copy" | "share";

function rankingPosterFilename() {
  return `${copy.ranking.boardTitle}-${new Date().toISOString().slice(0, 10)}.png`;
}

function createPosterFile(blob: Blob) {
  return new File([blob], rankingPosterFilename(), { type: "image/png" });
}

function supportsNativeFileShare(file: File) {
  return window.matchMedia("(max-width: 760px), (pointer: coarse)").matches
    && typeof navigator.share === "function"
    && typeof navigator.canShare === "function"
    && navigator.canShare({ files: [file] });
}

export function RankingBoard({ people }: { people: PersonSummary[] }) {
  const personIds = useMemo(() => people.map((person) => person.id), [people]);
  const personById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  const readyRef = useRef(false);
  const shareUrlRef = useRef<string | null>(null);
  const [board, setBoard] = useState<RankingState>(() => createRankingState(people.map((person) => person.id)));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rankPickerId, setRankPickerId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [sharePreview, setSharePreview] = useState<SharePreview | null>(null);
  const [shareMode, setShareMode] = useState<ShareMode>("copy");
  const [shareStatus, setShareStatus] = useState("");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        setBoard(normalizeRankingState(saved ? JSON.parse(saved) : null, personIds));
      } catch {
        setBoard(createRankingState(personIds));
      } finally {
        readyRef.current = true;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [personIds]);

  useEffect(() => {
    if (!readyRef.current) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(board));
  }, [board]);

  useEffect(() => () => {
    if (shareUrlRef.current) URL.revokeObjectURL(shareUrlRef.current);
  }, []);

  useEffect(() => {
    if (!rankPickerId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRankPickerId(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [rankPickerId]);

  const pickerPerson = rankPickerId ? personById.get(rankPickerId) : null;
  const pickerZone = rankPickerId
    ? ([...rankingTiers.map((tier) => tier.id), "unranked"] as RankingZoneId[])
      .find((zoneId) => board[zoneId].includes(rankPickerId))
    : undefined;

  const movePerson = (personId: string, destination: RankingZoneId, beforeId?: string) => {
    if (!personById.has(personId)) return;
    setBoard((current) => moveRankingItem(current, personId, destination, beforeId));
    setSelectedId(null);
    setRankPickerId(null);
  };

  const activateCard = (personId: string) => {
    const usesPicker = window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;
    if (usesPicker) {
      setSelectedId(personId);
      setRankPickerId(personId);
      return;
    }
    setSelectedId((current) => current === personId ? null : personId);
  };

  const droppedPersonId = (event: React.DragEvent) => (
    event.dataTransfer.getData("text/plain") || draggingId || ""
  );

  const handleZoneDrop = (event: React.DragEvent, destination: RankingZoneId) => {
    event.preventDefault();
    const personId = droppedPersonId(event);
    if (personId) movePerson(personId, destination);
    setDraggingId(null);
  };

  const handleCardDrop = (
    event: React.DragEvent,
    destination: RankingZoneId,
    beforeId: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const personId = droppedPersonId(event);
    if (personId && personId !== beforeId) movePerson(personId, destination, beforeId);
    setDraggingId(null);
  };

  const renderCards = (ids: string[], zoneId: RankingZoneId) => ids.map((personId) => {
    const person = personById.get(personId);
    if (!person) return null;
    const selected = selectedId === personId;
    return (
      <button
        className={`ranking-card ${selected ? "is-selected" : ""} ${draggingId === personId ? "is-dragging" : ""}`}
        type="button"
        key={person.id}
        draggable
        aria-pressed={selected}
        aria-haspopup="dialog"
        onClick={() => activateCard(personId)}
        onPointerUp={(event) => {
          if (event.pointerType !== "mouse") activateCard(personId);
        }}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", personId);
          setDraggingId(personId);
        }}
        onDragEnd={() => setDraggingId(null)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => handleCardDrop(event, zoneId, personId)}
      >
        <span className="ranking-card-photo">
          {person.coverImage ? (
            <Image src={person.coverImage} alt={`${person.name}的照片`} fill sizes="110px" draggable={false} />
          ) : (
            <span className="ranking-photo-placeholder" aria-hidden="true">暂无照片</span>
          )}
        </span>
        <strong>{person.name}</strong>
      </button>
    );
  });

  const reset = () => {
    if (!window.confirm(copy.ranking.resetConfirm)) return;
    const emptyBoard = createRankingState(personIds);
    setBoard(emptyBoard);
    setSelectedId(null);
    setRankPickerId(null);
    window.localStorage.removeItem(STORAGE_KEY);
  };

  const createSharePoster = async () => {
    setSharing(true);
    setShareStatus("");
    try {
      const visitorCount = await registerAndGetVisitorCount();
      const poster = await generateRankingPoster(board, people, {
        title: copy.ranking.boardTitle,
        visitorCount,
      });
      if (shareUrlRef.current) URL.revokeObjectURL(shareUrlRef.current);
      const url = URL.createObjectURL(poster.blob);
      shareUrlRef.current = url;
      setSharePreview({ ...poster, url });
      const nativeShareAvailable = supportsNativeFileShare(createPosterFile(poster.blob));
      setShareMode(nativeShareAvailable ? "share" : "copy");
      if (nativeShareAvailable) {
        setShareStatus(copy.ranking.shareReady);
      } else {
        try {
          await copyRankingPoster(poster.blob);
          setShareStatus(copy.ranking.shareCopied);
        } catch {
          setShareStatus(copy.ranking.shareReadyFallback);
        }
      }
    } catch (error) {
      setShareStatus(error instanceof Error ? error.message : copy.ranking.shareFailed);
    } finally {
      setSharing(false);
    }
  };

  const downloadShareImage = () => {
    if (!sharePreview) return;
    const link = document.createElement("a");
    link.href = sharePreview.url;
    link.download = rankingPosterFilename();
    link.click();
  };

  const shareOrCopyImage = async () => {
    if (!sharePreview) return;
    if (shareMode === "share") {
      try {
        await navigator.share({
          files: [createPosterFile(sharePreview.blob)],
          title: copy.ranking.shareDialogTitle,
        });
        setShareStatus(copy.ranking.shareShared);
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          setShareStatus(copy.ranking.shareCancelled);
          return;
        }
      }
    }
    try {
      await copyRankingPoster(sharePreview.blob);
      setShareStatus(copy.ranking.shareCopied);
    } catch {
      downloadShareImage();
      setShareStatus(copy.ranking.shareDownloadedFallback);
    }
  };

  const closeSharePreview = () => {
    setSharePreview(null);
    setShareStatus("");
  };

  return (
    <section className="ranking-board" aria-label={copy.ranking.title}>
      <header className="ranking-toolbar">
        <h2>{copy.ranking.boardTitle}</h2>
        <div className="ranking-actions">
          <button type="button" onClick={() => void createSharePoster()} disabled={sharing}>
            {sharing ? copy.ranking.shareGenerating : copy.ranking.shareButton}
          </button>
          <button type="button" onClick={reset}>{copy.ranking.resetButton}</button>
        </div>
      </header>

      <div className="ranking-workspace">
        <div className="ranking-tier-list">
          {rankingTiers.map((tier) => (
            <section className={`ranking-tier tier-${tier.id}`} key={tier.id}>
              <button
                className="ranking-tier-label"
                type="button"
                onClick={() => selectedId && movePerson(selectedId, tier.id)}
                aria-label={selectedId ? `将已选嘉宾放入${tier.label}` : `${tier.label}档`}
              >
                <strong>{tier.label}</strong>
              </button>
              <div
                className="ranking-lane"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => handleZoneDrop(event, tier.id)}
              >
                {renderCards(board[tier.id], tier.id)}
              </div>
            </section>
          ))}
        </div>

        <section className="ranking-pool">
          <header>
            <div><h2>{copy.ranking.poolTitle}</h2><p>{copy.ranking.poolHint}</p></div>
            {selectedId ? <button type="button" onClick={() => movePerson(selectedId, "unranked")}>{copy.ranking.poolAction}</button> : null}
          </header>
          <div
            className={`ranking-pool-cards ${board.unranked.length ? "" : "is-empty"}`}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => handleZoneDrop(event, "unranked")}
          >
            {renderCards(board.unranked, "unranked")}
            {!board.unranked.length ? <span>{copy.ranking.emptyPool}</span> : null}
          </div>
        </section>
      </div>

      {pickerPerson ? (
        <div className="ranking-picker-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setRankPickerId(null);
        }}>
          <section className="ranking-picker" role="dialog" aria-modal="true" aria-labelledby="ranking-picker-title">
            <header>
              <span className="ranking-picker-photo">
                {pickerPerson.coverImage ? (
                  <Image src={pickerPerson.coverImage} alt="" fill sizes="58px" draggable={false} />
                ) : (
                  <span className="ranking-photo-placeholder" aria-hidden="true">暂无照片</span>
                )}
              </span>
              <div>
                <small>{copy.ranking.pickerEyebrow}</small>
                <h2 id="ranking-picker-title">{pickerPerson.name}</h2>
              </div>
              <button className="ranking-picker-close" type="button" onClick={() => setRankPickerId(null)} aria-label={copy.ranking.pickerClose}>×</button>
            </header>
            <div className="ranking-picker-options">
              {rankingTiers.map((tier) => (
                <button
                  className={`ranking-picker-option picker-${tier.id} ${pickerZone === tier.id ? "is-current" : ""}`}
                  type="button"
                  key={tier.id}
                  onClick={() => movePerson(pickerPerson.id, tier.id)}
                >
                  <strong>{tier.label}</strong>
                  <span>{tier.description}</span>
                  {pickerZone === tier.id ? <small>{copy.ranking.pickerCurrent}</small> : null}
                </button>
              ))}
              {pickerZone !== "unranked" ? (
                <button className="ranking-picker-unranked" type="button" onClick={() => movePerson(pickerPerson.id, "unranked")}>
                  {copy.ranking.poolAction}
                </button>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}

      {sharePreview ? (
        <div className="ranking-share-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeSharePreview();
        }}>
          <section className="ranking-share-dialog" role="dialog" aria-modal="true" aria-labelledby="ranking-share-title">
            <header>
              <div>
                <h2 id="ranking-share-title">{copy.ranking.shareDialogTitle}</h2>
                <p>{shareStatus}</p>
              </div>
              <button type="button" onClick={closeSharePreview} aria-label={copy.ranking.shareClose}>×</button>
            </header>
            <div className="ranking-share-preview">
              <Image
                src={sharePreview.url}
                alt={`${copy.ranking.boardTitle}分享图片预览`}
                width={sharePreview.width}
                height={sharePreview.height}
                unoptimized
              />
            </div>
            <footer>
              <button type="button" onClick={() => void shareOrCopyImage()}>
                {shareMode === "share" ? copy.ranking.shareNativeButton : copy.ranking.shareCopyButton}
              </button>
              <a href={sharePreview.url} download={rankingPosterFilename()}>
                {copy.ranking.shareDownloadButton}
              </a>
            </footer>
          </section>
        </div>
      ) : null}
    </section>
  );
}
