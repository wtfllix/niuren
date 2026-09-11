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
import type { RankingBoardDefinition } from "@/lib/ranking-items";
import { registerAndGetVisitorCount } from "@/lib/visitor-client";
import { isWebviewBridgeAvailable, sharePosterBlob } from "@/lib/webview-bridge";
import { useWebviewOverlay } from "@/lib/use-webview-overlay";

const STORAGE_KEY_PREFIX = "niuren-ranking-v3";

type SharePreview = {
  blob: Blob;
  height: number;
  url: string;
  width: number;
};

type ShareMode = "copy" | "share";

function rankingPosterFilename(title: string) {
  const safeTitle = title.replace(/[\\/:*?"<>|]/g, "-").trim() || copy.ranking.boardTitle;
  return `${safeTitle}-${new Date().toISOString().slice(0, 10)}.png`;
}

function createPosterFile(blob: Blob, title: string) {
  return new File([blob], rankingPosterFilename(title), { type: "image/png" });
}

function supportsNativeFileShare(file: File) {
  return window.matchMedia("(max-width: 760px), (pointer: coarse)").matches
    && typeof navigator.share === "function"
    && typeof navigator.canShare === "function"
    && navigator.canShare({ files: [file] });
}

function RankingSession({ boardDefinition }: { boardDefinition: RankingBoardDefinition }) {
  const { items } = boardDefinition;
  const storageKey = `${STORAGE_KEY_PREFIX}:${boardDefinition.id}`;
  const itemIds = useMemo(() => items.map((item) => item.id), [items]);
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const readyRef = useRef(false);
  const shareUrlRef = useRef<string | null>(null);
  const [board, setBoard] = useState<RankingState>(() => createRankingState(items.map((item) => item.id)));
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
        const saved = window.localStorage.getItem(storageKey);
        setBoard(normalizeRankingState(saved ? JSON.parse(saved) : null, itemIds));
      } catch {
        setBoard(createRankingState(itemIds));
      } finally {
        readyRef.current = true;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [itemIds, storageKey]);

  useEffect(() => {
    if (!readyRef.current) return;
    window.localStorage.setItem(storageKey, JSON.stringify(board));
  }, [board, storageKey]);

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

  const pickerItem = rankPickerId ? itemById.get(rankPickerId) : null;
  const pickerZone = rankPickerId
    ? ([...rankingTiers.map((tier) => tier.id), "unranked"] as RankingZoneId[])
      .find((zoneId) => board[zoneId].includes(rankPickerId))
    : undefined;

  const moveItem = (itemId: string, destination: RankingZoneId, beforeId?: string) => {
    if (!itemById.has(itemId)) return;
    setBoard((current) => moveRankingItem(current, itemId, destination, beforeId));
    setSelectedId(null);
    setRankPickerId(null);
  };

  const activateCard = (itemId: string) => {
    const usesPicker = window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;
    if (usesPicker) {
      setSelectedId(itemId);
      setRankPickerId(itemId);
      return;
    }
    setSelectedId((current) => current === itemId ? null : itemId);
  };

  const droppedPersonId = (event: React.DragEvent) => (
    event.dataTransfer.getData("text/plain") || draggingId || ""
  );

  const handleZoneDrop = (event: React.DragEvent, destination: RankingZoneId) => {
    event.preventDefault();
    const itemId = droppedPersonId(event);
    if (itemId) moveItem(itemId, destination);
    setDraggingId(null);
  };

  const handleCardDrop = (
    event: React.DragEvent,
    destination: RankingZoneId,
    beforeId: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const itemId = droppedPersonId(event);
    if (itemId && itemId !== beforeId) moveItem(itemId, destination, beforeId);
    setDraggingId(null);
  };

  const renderCards = (ids: string[], zoneId: RankingZoneId) => ids.map((itemId) => {
    const item = itemById.get(itemId);
    if (!item) return null;
    const selected = selectedId === itemId;
    return (
      <button
        className={`ranking-card ${selected ? "is-selected" : ""} ${draggingId === itemId ? "is-dragging" : ""}`}
        type="button"
        key={item.id}
        draggable
        aria-pressed={selected}
        aria-haspopup="dialog"
        onClick={() => activateCard(itemId)}
        onPointerUp={(event) => {
          if (event.pointerType !== "mouse") activateCard(itemId);
        }}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", itemId);
          setDraggingId(itemId);
        }}
        onDragEnd={() => setDraggingId(null)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => handleCardDrop(event, zoneId, itemId)}
      >
        <span className="ranking-card-photo">
          {item.image ? (
            <Image src={item.image} alt={`${item.name}的图片`} fill sizes="(max-width: 760px) 86px, 106px" draggable={false} />
          ) : (
            <span className="ranking-photo-placeholder" aria-hidden="true">暂无照片</span>
          )}
        </span>
        <strong>{item.name}</strong>
      </button>
    );
  });

  const reset = () => {
    if (!window.confirm(copy.ranking.resetConfirm)) return;
    const emptyBoard = createRankingState(itemIds);
    setBoard(emptyBoard);
    setSelectedId(null);
    setRankPickerId(null);
    window.localStorage.removeItem(storageKey);
  };

  const createSharePoster = async () => {
    setSharing(true);
    setShareStatus("");
    try {
      const visitorCount = await registerAndGetVisitorCount();
      const poster = await generateRankingPoster(board, items, {
        title: boardDefinition.title,
        visitorCount,
      });
      if (shareUrlRef.current) URL.revokeObjectURL(shareUrlRef.current);
      const url = URL.createObjectURL(poster.blob);
      shareUrlRef.current = url;
      setSharePreview({ ...poster, url });
      const appWebviewAvailable = isWebviewBridgeAvailable();
      const nativeShareAvailable = supportsNativeFileShare(createPosterFile(poster.blob, boardDefinition.title));
      setShareMode(appWebviewAvailable || nativeShareAvailable ? "share" : "copy");
      if (appWebviewAvailable || nativeShareAvailable) {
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
    link.download = rankingPosterFilename(boardDefinition.title);
    link.click();
  };

  const shareOrCopyImage = async () => {
    if (!sharePreview) return;
    if (shareMode === "share") {
      // Inside the approved App WebView the native share-poster bridge wins.
      if (isWebviewBridgeAvailable()) {
        const bridgeResult = await sharePosterBlob({
          blob: sharePreview.blob,
          fileName: rankingPosterFilename(boardDefinition.title),
          title: boardDefinition.title,
        });
        if (bridgeResult.ok) {
          setShareStatus(copy.ranking.shareShared);
          return;
        }
        // Bridge refused (for example an oversized poster): keep the browser fallback.
      }
      try {
        await navigator.share({
          files: [createPosterFile(sharePreview.blob, boardDefinition.title)],
          title: boardDefinition.title,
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

  // Android back closes the share preview first, then the tier picker.
  useWebviewOverlay(rankPickerId !== null, () => setRankPickerId(null));
  useWebviewOverlay(sharePreview !== null, closeSharePreview);

  return (
    <div className="ranking-session">
      <section className="ranking-board" aria-label={copy.ranking.title}>
        <header className="ranking-toolbar">
          <div>
            <h2>{boardDefinition.title}</h2>
            {boardDefinition.description ? <p>{boardDefinition.description}</p> : null}
          </div>
          <div className="ranking-actions">
            <button type="button" onClick={() => void createSharePoster()} disabled={sharing}>
              {sharing ? copy.ranking.shareGenerating : copy.ranking.shareButton}
            </button>
            <button type="button" onClick={reset}>{copy.ranking.resetButton}</button>
          </div>
        </header>

        <div className="ranking-tier-list">
          {rankingTiers.map((tier) => (
            <section className={`ranking-tier tier-${tier.id}`} key={tier.id}>
              <button
                className="ranking-tier-label"
                type="button"
                onClick={() => selectedId && moveItem(selectedId, tier.id)}
                aria-label={selectedId ? `将已选项目放入${tier.label}` : `${tier.label}档`}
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
      </section>

      <section className="ranking-pool">
        <header>
          <div><h2>{copy.ranking.poolTitle}</h2><p>{copy.ranking.poolHint}</p></div>
          {selectedId ? <button type="button" onClick={() => moveItem(selectedId, "unranked")}>{copy.ranking.poolAction}</button> : null}
        </header>
        <div
          className={`ranking-pool-cards ${board.unranked.length ? "" : "is-empty"}`}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => handleZoneDrop(event, "unranked")}
        >
          {renderCards(board.unranked, "unranked")}
          {!board.unranked.length ? (
            <span>{items.length ? copy.ranking.emptyPool : "尚未导入夯拉榜候选数据。"}</span>
          ) : null}
        </div>
      </section>

      {pickerItem ? (
        <div className="ranking-picker-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setRankPickerId(null);
        }}>
          <section className="ranking-picker" role="dialog" aria-modal="true" aria-labelledby="ranking-picker-title">
            <header>
              <span className="ranking-picker-photo">
                {pickerItem.image ? (
                  <Image src={pickerItem.image} alt="" fill sizes="58px" draggable={false} />
                ) : (
                  <span className="ranking-photo-placeholder" aria-hidden="true">暂无照片</span>
                )}
              </span>
              <div>
                <small>{copy.ranking.pickerEyebrow}</small>
                <h2 id="ranking-picker-title">{pickerItem.name}</h2>
              </div>
              <button className="ranking-picker-close" type="button" onClick={() => setRankPickerId(null)} aria-label={copy.ranking.pickerClose}>×</button>
            </header>
            <div className="ranking-picker-options">
              {rankingTiers.map((tier) => (
                <button
                  className={`ranking-picker-option picker-${tier.id} ${pickerZone === tier.id ? "is-current" : ""}`}
                  type="button"
                  key={tier.id}
                  onClick={() => moveItem(pickerItem.id, tier.id)}
                >
                  <strong>{tier.label}</strong>
                  <span>{tier.description}</span>
                  {pickerZone === tier.id ? <small>{copy.ranking.pickerCurrent}</small> : null}
                </button>
              ))}
              {pickerZone !== "unranked" ? (
                <button className="ranking-picker-unranked" type="button" onClick={() => moveItem(pickerItem.id, "unranked")}>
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
                alt={`${boardDefinition.title}分享图片预览`}
                width={sharePreview.width}
                height={sharePreview.height}
                unoptimized
              />
            </div>
            <footer>
              <button type="button" onClick={() => void shareOrCopyImage()}>
                {shareMode === "share" ? copy.ranking.shareNativeButton : copy.ranking.shareCopyButton}
              </button>
              <a href={sharePreview.url} download={rankingPosterFilename(boardDefinition.title)}>
                {copy.ranking.shareDownloadButton}
              </a>
            </footer>
          </section>
        </div>
      ) : null}
    </div>
  );
}

export function RankingBoard({ boards }: { boards: RankingBoardDefinition[] }) {
  const [selectedBoardId, setSelectedBoardId] = useState(boards[0]?.id ?? "");
  const selectedBoard = boards.find((board) => board.id === selectedBoardId) ?? boards[0];

  if (!selectedBoard) return <p className="ranking-empty-catalog">目前还没有可用榜单。</p>;

  return (
    <div className="ranking-layout">
      <nav className="ranking-board-switcher" aria-label="切换夯拉榜">
        {boards.map((board) => (
          <button
            type="button"
            key={board.id}
            className={board.id === selectedBoard.id ? "is-active" : ""}
            aria-pressed={board.id === selectedBoard.id}
            onClick={() => setSelectedBoardId(board.id)}
          >
            <strong>{board.title}</strong>
            <small>{board.items.length} 项</small>
          </button>
        ))}
      </nav>
      <RankingSession key={selectedBoard.id} boardDefinition={selectedBoard} />
    </div>
  );
}
