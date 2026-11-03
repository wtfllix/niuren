"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Check, PawPrint } from "lucide-react";
import { AccountLoginDialog } from "@/components/account-controls";
import type { InteractionReward } from "@/lib/interaction-rewards";
import { notifyPointReward } from "@/lib/point-feedback";

type Checkin = { checkedInToday: boolean; totalDays: number; lastCheckinDate: string | null };
type PillState =
  | { kind: "loading" | "guest" | "error" }
  | { kind: "ready"; checkin: Checkin };

async function requestCheckinStatus(signal?: AbortSignal): Promise<PillState> {
  const response = await fetch("/api/account/check-in", { cache: "no-store", signal });
  if (response.status === 401) return { kind: "guest" };
  if (!response.ok) throw new Error("Unable to load check-in status");
  const data = await response.json() as { checkin: Checkin };
  return { kind: "ready", checkin: data.checkin };
}

export function HomeCheckinPill() {
  const pathname = usePathname();
  const [state, setState] = useState<PillState>({ kind: "loading" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [loginOpen, setLoginOpen] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (pathname !== "/") return;
    const controller = new AbortController();
    void requestCheckinStatus(controller.signal)
      .then((next) => setState(next))
      .catch(() => { if (!controller.signal.aborted) setState({ kind: "error" }); });
    return () => controller.abort();
  }, [pathname]);

  function retryLoad() {
    setState({ kind: "loading" });
    setError("");
    void requestCheckinStatus()
      .then((next) => setState(next))
      .catch(() => setState({ kind: "error" }));
  }

  async function checkIn() {
    if (state.kind !== "ready" || state.checkin.checkedInToday || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/account/check-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!response.ok) throw new Error("Unable to check in");
      const data = await response.json() as { checkin: Checkin; reward?: InteractionReward };
      setState({ kind: "ready", checkin: data.checkin });
      notifyPointReward(data.reward, "打卡成功，");
    } catch {
      setError("打卡失败，请稍后重试");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  if (pathname !== "/") return null;

  const checkedIn = state.kind === "ready" && state.checkin.checkedInToday;
  return <div className="home-checkin-wrap">
    {state.kind === "loading" ? <span className="home-checkin-pill is-loading" role="status" aria-label="正在读取打卡状态"><span aria-hidden="true" /></span>
      : state.kind === "error" ? <button type="button" className="home-checkin-pill" onClick={retryLoad} aria-label="重新读取打卡状态">暂不可用</button>
      : <button
          type="button"
          className={`home-checkin-pill${checkedIn ? " is-complete" : " is-action"}`}
          disabled={checkedIn || submitting}
          aria-label={checkedIn ? `今日已打卡，累计 ${state.checkin.totalDays} 天` : "今日打卡"}
          onClick={() => { if (state.kind === "guest") setLoginOpen(true); else void checkIn(); }}
        >{checkedIn ? <Check size={14} strokeWidth={2.6} aria-hidden="true" /> : <PawPrint size={14} strokeWidth={2.3} aria-hidden="true" />}{checkedIn ? <><span className="home-checkin-checked-prefix">挤一挤 · </span>累计 {state.checkin.totalDays} 天</> : submitting ? "正在打卡…" : "今日打卡"}</button>}
    {error && <span className="home-checkin-error" role="alert">{error}</span>}
    {loginOpen && <AccountLoginDialog returnTo="/" onClose={() => setLoginOpen(false)} />}
  </div>;
}
