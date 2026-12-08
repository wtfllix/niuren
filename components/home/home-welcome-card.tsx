"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, RefreshCw, UserRound } from "lucide-react";
import { useHomeAccount } from "@/components/home/home-account-context";
import { accountDisplayName } from "@/lib/account-profile-validation";

export function HomeWelcomeCard() {
  const { loading, refreshing, error, state, openLogin, refreshAccount } = useHomeAccount();
  const user = state?.user ?? null;
  const authConfirmedEnabled = !loading && !error && state?.enabled === true;
  const authConfirmedDisabled = !loading && !error && state?.enabled === false;
  const authRequestFailed = !loading && error !== null;
  const totalCheckinDays =
    typeof state?.residentStatus?.totalCheckinDays === "number"
      ? state.residentStatus.totalCheckinDays
      : typeof state?.residentStatus?.totalDays === "number"
        ? state.residentStatus.totalDays
        : undefined;
  const displayName = user ? accountDisplayName(user.name, user.publicNumber) : "";

  return (
    <section className="home-dash-card home-dash-welcome" aria-labelledby="home-title">
      <header className="home-welcome-head">
        <p className="home-welcome-plate-mark">NIU123 · RESIDENCE PERMIT</p>
        <h1 id="home-title">牛棚居住许可</h1>
      </header>

      {loading ? (
        <div className="home-welcome-body is-loading" aria-busy="true">
          <div className="home-welcome-identity-row">
            <div className="home-welcome-avatar-skeleton" aria-hidden="true" />
            <div className="home-welcome-meta-skeleton" aria-hidden="true">
              <span />
              <span />
            </div>
          </div>
          <div className="home-welcome-footer is-skeleton" aria-hidden="true">
            <span className="home-welcome-footer-skeleton" />
            <span className="home-welcome-footer-skeleton is-short" />
          </div>
        </div>
      ) : user ? (
        <div className="home-welcome-body is-resident">
          <div className="home-welcome-identity-row">
            <span className="home-welcome-avatar">
              {user.avatarUrl ? (
                <Image
                  src={user.avatarUrl}
                  alt={`${displayName} 的头像`}
                  fill
                  sizes="54px"
                  unoptimized
                />
              ) : (
                <UserRound size={24} aria-hidden="true" />
              )}
            </span>
            <div className="home-welcome-identity">
              <strong className="home-welcome-name" title={displayName}>
                {displayName}
              </strong>
              <span className="home-welcome-niuid">NIU ID {user.publicNumber}</span>
            </div>
          </div>

          <div className="home-welcome-footer">
            {typeof totalCheckinDays === "number" ? (
              <span className="home-welcome-checkin">累计打卡 {totalCheckinDays} 天</span>
            ) : (
              <span className="home-welcome-checkin" aria-hidden="true" />
            )}
            <Link
              href="/account"
              className="home-welcome-permit-link"
              aria-label="查看我的牛棚居住许可"
            >
              <span>查看许可</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : authRequestFailed ? (
        <div className="home-welcome-body is-status is-error">
          <p className="home-welcome-status-copy" role="status">
            暂时无法连接账户服务
          </p>
          <button
            type="button"
            className="home-welcome-retry-btn"
            onClick={() => void refreshAccount()}
            disabled={refreshing}
          >
            <RefreshCw
              size={13}
              aria-hidden="true"
              className={refreshing ? "home-welcome-spin" : undefined}
            />
            <span>{refreshing ? "重新连接中..." : "重新连接"}</span>
          </button>
        </div>
      ) : authConfirmedDisabled ? (
        <div className="home-welcome-body is-status is-disabled">
          <p className="home-welcome-status-copy" role="status">
            账户服务暂不可用
          </p>
        </div>
      ) : authConfirmedEnabled ? (
        <div className="home-welcome-body is-guest">
          <span className="home-welcome-guest-avatar" aria-hidden="true">
            <UserRound size={22} />
          </span>
          <button
            type="button"
            className="home-dash-primary-btn home-welcome-login-btn"
            onClick={openLogin}
          >
            登录 / 注册
          </button>
        </div>
      ) : null}
    </section>
  );
}
