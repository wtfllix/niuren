"use client";

import Image from "next/image";
import { useState } from "react";
import type { CowCompanionState } from "./use-cow-companion";

const cowStates: CowCompanionState[] = ["idle", "active", "sleep"];

export function CompanionCow({ state }: { state: CowCompanionState }) {
  const [loaded, setLoaded] = useState<Partial<Record<CowCompanionState, boolean>>>({});
  // Keep idle visible until the requested image is ready, including slow first
  // downloads. All three original files load eagerly into the same fixed frame.
  const displayedState = loaded[state] ? state : "idle";

  return <button type="button" className="companion-cow" aria-label="和牛崽打个招呼" data-state={state}>
    <span className="cow-companion-visual" data-state={displayedState}>
      {cowStates.map((imageState) => <Image key={imageState}
        src={`/companion/cow/${imageState}.png?v=3`} alt="" aria-hidden="true"
        width={1254} height={1254} unoptimized loading="eager" draggable={false}
        className={imageState === displayedState ? "is-current" : undefined}
        onLoad={() => setLoaded((current) => ({ ...current, [imageState]: true }))} />)}
    </span>
  </button>;
}
