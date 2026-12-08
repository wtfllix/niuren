"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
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
  residentStatus?: { totalDays: number };
};

type HomeAccountContextValue = {
  loading: boolean;
  state: HomeAccountState | null;
  openLogin: () => void;
  refreshAccount: () => Promise<void>;
  updateHonorDisplay: (honorIds: string[]) => Promise<string[]>;
};

const ACCOUNT_AVATAR_EVENT = "niuren:account-avatar-changed";

const HomeAccountContext = createContext<HomeAccountContextValue | null>(null);

export function HomeAccountProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<HomeAccountState | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);

  const refreshAccount = useCallback(async () => {
    try {
      const data = await fetchAccountState<HomeAccountState>({ force: true });
      setState(data);
    } catch {
      setState({ enabled: false, user: null });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchAccountState<HomeAccountState>()
      .then((data) => {
        if (active) setState(data);
      })
      .catch(() => {
        if (active) setState({ enabled: false, user: null });
      })
      .finally(() => {
        if (active) setLoading(false);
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
    invalidateAccountCache();
    setState((current) =>
      current?.honors
        ? { ...current, honors: { ...current.honors, display: saved } }
        : current,
    );
    return saved;
  }, []);

  const handleSignedIn = useCallback(() => {
    setLoginOpen(false);
    notifyAccountStateChanged();
  }, []);

  return (
    <HomeAccountContext.Provider
      value={{ loading, state, openLogin, refreshAccount, updateHonorDisplay }}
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
