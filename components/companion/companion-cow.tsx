"use client";

import Image from "next/image";
import { useState } from "react";
import { DEFAULT_COMPANION_ASSETS, type CompanionAssets, type CompanionState } from "@/lib/companions/types";

const cowStates: CompanionState[] = ["active", "sleep"];

export function CompanionCow({ state, assets = DEFAULT_COMPANION_ASSETS }: { state: CompanionState; assets?: CompanionAssets }) {
  return <div className="companion-stage">
    <CowVisual key={JSON.stringify(assets)} state={state} assets={assets} />
  </div>;
}

function CowVisual({ state, assets }: { state: CompanionState; assets: CompanionAssets }) {
  const [loaded, setLoaded] = useState<Partial<Record<CompanionState, boolean>>>({});
  const [failed, setFailed] = useState(false);
  if (failed) return <CowVisual state={state} assets={DEFAULT_COMPANION_ASSETS} />;
  // Keep the awake image visible while sleep loads into the same fixed frame.
  const displayedState = loaded[state] ? state : "active";

  return <button type="button" className="companion-cow" aria-label="和牛崽打个招呼" data-state={state}>
    <span className="cow-companion-visual" data-state={displayedState}>
      {cowStates.map((imageState) => <Image key={imageState}
        src={assets[imageState] || DEFAULT_COMPANION_ASSETS[imageState]} alt="" aria-hidden="true"
        width={1254} height={1254} unoptimized loading="eager" draggable={false}
        className={imageState === displayedState ? "is-current" : undefined}
        onLoad={() => setLoaded((current) => ({ ...current, [imageState]: true }))}
        onError={() => { if (assets !== DEFAULT_COMPANION_ASSETS) setFailed(true); }} />)}
    </span>
  </button>;
}
