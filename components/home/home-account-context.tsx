"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AccountLoginDialog } from "@/components/account-controls";
import {
  ACCOUNT_STATE_CHANGED_EVENT,
  fetchAccountState,
  invalidateAccountCache,
  notifyAccountStateChanged,
} from "@/lib/account-client";
import type { AccountHonorCollectionItem } from "@/lib/account-honors";

export type HomeAccountUser = {
  id: string;
  role?: "user" | "admin";
  name: string;
  email: string;
  publicNumber: number;
  joinedAt?: string;
  avatarUrl?: string | null;
};

export type HomeAccountHonors = {
  owned: { id: string; unlockedAt: string; source: string }[];
  display: string[];
  collection: AccountHonorCollectionItem[];
};

export type HomeAccountState = {
  enabled: boolean;
  user: HomeAccountUser | null;
  honors?: HomeAccountHonors;
  residentStatus?: {
    totalCheckinDays?: number;
    totalDays?: number;
  };
  quickLinks?: string[];
};

type HomeAccountContextValue = {
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  state: HomeAccountState | null;
  openLogin: () => void;
  refreshAccount: () => Promise<void>;
  updateHonorDisplay: (honorIds: string[]) => Promise<string[]>;
  updateQuickLinks: (quickLinkIds: string[]) => Promise<string[]>;
};

const ACCOUNT_AVATAR_EVENT = "niuren:account-avatar-changed";

const HomeAccountContext = createContext<HomeAccountContextValue | null>(null);

export function HomeAccountProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<HomeAccountState | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const requestSeqRef = useRef(0);
  const ignoreSelfAccountEventRef = useRef(false);

  const refreshAccount = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setRefreshing(true);
    try {
      const data = await fetchAccountState<HomeAccountState>({ force: true });
      if (seq !== requestSeqRef.current) return;
      if (typeof data?.enabled !== "boolean") {
        throw new Error("暂时无法确认账户状态，请稍后重试。");
      }
      setState(data);
      setError(null);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setState(null);
      setError(
        err instanceof Error && err.message
          ? err.message
          : "暂时无法连接账户服务，请稍后重试。",
      );
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const seq = ++requestSeqRef.current;
    void fetchAccountState<HomeAccountState>()
      .then((data) => {
        if (!active || seq !== requestSeqRef.current) return;
        if (typeof data?.enabled !== "boolean") {
          setState(null);
          setError("暂时无法确认账户状态，请稍后重试。");
          return;
        }
        setState(data);
        setError(null);
      })
      .catch((err) => {
        if (!active || seq !== requestSeqRef.current) return;
        setState(null);
        setError(
          err instanceof Error && err.message
            ? err.message
            : "暂时无法连接账户服务，请稍后重试。",
        );
      })
      .finally(() => {
        if (active && seq === requestSeqRef.current) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onAvatarChanged = (event: Event) => {
      const avatarUrl = (event as CustomEvent<{ avatarUrl: string }>).detail?.avatarUrl;
      if (!avatarUrl) return;
      invalidateAccountCache();
      setState((current) =>
        current?.user ? { ...current, user: { ...current.user, avatarUrl } } : current,
      );
    };
    const onAccountChanged = () => {
      if (ignoreSelfAccountEventRef.current) return;
      void refreshAccount();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void refreshAccount();
      }
    };
    window.addEventListener(ACCOUNT_AVATAR_EVENT, onAvatarChanged);
    window.addEventListener(ACCOUNT_STATE_CHANGED_EVENT, onAccountChanged);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener(ACCOUNT_AVATAR_EVENT, onAvatarChanged);
      window.removeEventListener(ACCOUNT_STATE_CHANGED_EVENT, onAccountChanged);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [refreshAccount]);

  const openLogin = useCallback(() => {
    setLoginOpen(true);
  }, []);

  const updateHonorDisplay = useCallback(async (honorIds: string[]) => {
    const response = await fetch("/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update-honor-display", honorIds }),
    });
    const data = (await response.json()) as { honorIds?: string[]; error?: string };
    if (!response.ok) {
      throw new Error(data.error || "保存荣誉展示失败，请稍后重试。");
    }
    const saved = Array.isArray(data.honorIds) ? data.honorIds : honorIds;
    requestSeqRef.current += 1;
    setState((current) =>
      current?.honors
        ? { ...current, honors: { ...current.honors, display: saved } }
        : current,
    );
    ignoreSelfAccountEventRef.current = true;
    try {
      notifyAccountStateChanged();
    } finally {
      ignoreSelfAccountEventRef.current = false;
    }
    return saved;
  }, []);

  const updateQuickLinks = useCallback(async (quickLinkIds: string[]) => {
    const response = await fetch("/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update-quick-links", quickLinkIds }),
    });
    const data = (await response.json()) as { quickLinks?: string[]; error?: string };
    if (!response.ok) {
      throw new Error(data.error || "保存快捷入口失败，请稍后重试。");
    }
    const saved = Array.isArray(data.quickLinks) ? data.quickLinks : quickLinkIds;
    invalidateAccountCache();
    setState((current) => (current ? { ...current, quickLinks: saved } : current));
    return saved;
  }, []);

  const handleSignedIn = useCallback(() => {
    setLoginOpen(false);
    notifyAccountStateChanged();
  }, []);

  return (
    <HomeAccountContext.Provider
      value={{
        loading,
        refreshing,
        error,
        state,
        openLogin,
        refreshAccount,
        updateHonorDisplay,
        updateQuickLinks,
      }}
    >
      {children}
      {loginOpen ? (
        <AccountLoginDialog
          returnTo="/"
          onSignedIn={handleSignedIn}
          onClose={() => setLoginOpen(false)}
        />
      ) : null}
    </HomeAccountContext.Provider>
  );
}

export function useHomeAccount() {
  const context = useContext(HomeAccountContext);
  if (!context) {
    throw new Error("useHomeAccount must be used inside HomeAccountProvider");
  }
  return context;
}
