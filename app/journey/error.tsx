"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function JourneyError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[journey] render error", error);
  }, [error]);

  return (
    <div className="shell">
      <div className="journey-error-box" role="alert">
        <h1>户外回忆世界暂时加载失败</h1>
        <p>可能是网络波动导致页面未完整加载，你可以重试或先返回首页看板。</p>
        <div className="journey-error-actions">
          <button type="button" className="journey-back-link" onClick={reset}>
            重新加载
          </button>
          <Link href="/" className="journey-back-link">
            返回首页看板
          </Link>
        </div>
      </div>
    </div>
  );
}
