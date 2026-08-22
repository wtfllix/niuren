"use client";

import { useEffect, useState } from "react";
import { copy } from "@/lib/copy";
import { registerAndGetVisitorCount } from "@/lib/visitor-client";

export function VisitorBanner() {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void registerAndGetVisitorCount(controller.signal).then((result) => {
      if (result !== null) setCount(result);
    });
    return () => controller.abort();
  }, []);

  if (count === null) return null;
  return (
    <aside className="visitor-banner" aria-live="polite">
      <span aria-hidden="true">🐮</span>
      {copy.home.visitorPrefix}
      <strong>{new Intl.NumberFormat("zh-CN").format(count)}</strong>
      {copy.home.visitorSuffix}
    </aside>
  );
}
