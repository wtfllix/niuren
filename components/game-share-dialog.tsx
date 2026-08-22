"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { GamePoster } from "@/lib/game-posters";
import { copyRankingPoster } from "@/lib/ranking-poster";

export function GameShareDialog({
  filename,
  onClose,
  poster,
  title,
}: {
  filename: string;
  onClose: () => void;
  poster: GamePoster;
  title: string;
}) {
  const [status, setStatus] = useState("分享图已生成，可以复制或下载。");
  const [url] = useState(() => URL.createObjectURL(poster.blob));

  useEffect(() => {
    return () => URL.revokeObjectURL(url);
  }, [url]);

  const copyImage = async () => {
    try {
      await copyRankingPoster(poster.blob);
      setStatus("图片已复制，可以直接粘贴分享。");
    } catch {
      setStatus("浏览器未允许复制图片，请下载后分享。");
    }
  };

  return (
    <div className="ranking-share-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="ranking-share-dialog" role="dialog" aria-modal="true" aria-labelledby="game-share-title">
        <header>
          <div><h2 id="game-share-title">{title}</h2><p>{status}</p></div>
          <button type="button" onClick={onClose} aria-label="关闭分享预览">×</button>
        </header>
        <div className="ranking-share-preview">
          {url ? <Image src={url} alt={`${title}预览`} width={poster.width} height={poster.height} unoptimized /> : null}
        </div>
        <footer>
          <button type="button" onClick={() => void copyImage()}>复制图片</button>
          {url ? <a href={url} download={`${filename}.png`}>下载图片</a> : null}
        </footer>
      </section>
    </div>
  );
}
