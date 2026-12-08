"use client";

import Image from "next/image";
import Link from "next/link";
import { CalendarCheck2, Sparkles, UserRound } from "lucide-react";
import { useHomeAccount } from "@/components/home/home-account-context";
import { accountDisplayName } from "@/lib/account-profile-validation";

export function HomeWelcomeCard() {
  const { loading, state, openLogin } = useHomeAccount();
  const user = state?.user ?? null;
  const authAvailable = state?.enabled ?? false;
  const totalCheckinDays = state?.residentStatus?.totalDays;

  return (
    <section className="home-dash-card home-dash-welcome" aria-labelledby="home-title">
      <div className="home-welcome-head">
        <div className="home-welcome-plate-mark" aria-hidden="true">
          <span>NIU123 · PASS</span>
        </div>
        <h1 id="home-title">牛人牛大了！</h1>
        <p className="home-welcome-en">Let&apos;s gooooo!</p>
      </div>

      {loading ? (
        <div className="home-welcome-user is-loading" aria-busy="true">
          <div className="home-welcome-avatar-skeleton" aria-hidden="true" />
          <div className="home-welcome-meta-skeleton" aria-hidden="true">
            <span />
            <span />
          </div>
        </div>
      ) : user ? (
        <div className="home-welcome-body">
          <p className="home-welcome-greeting">
            <Sparkles size={13} aria-hidden="true" />
            <span>欢迎回牛棚！</span>
          </p>
          <Link href="/account" className="home-welcome-user" aria-label="前往我的牛棚通行证">
            <span className="home-welcome-avatar">
              {user.avatarUrl ? (
                <Image
                  src={user.avatarUrl}
                  alt={`${accountDisplayName(user.name, user.publicNumber)} 的头像`}
                  fill
                  sizes="44px"
                  unoptimized
                />
              ) : (
                <UserRound size={20} aria-hidden="true" />
              )}
            </span>
            <span className="home-welcome-identity">
              <strong className="home-welcome-name">
                {accountDisplayName(user.name, user.publicNumber)}
              </strong>
              <span className="home-welcome-badges">
                <span className="home-welcome-niuid">NIU ID {user.publicNumber}</span>
                {typeof totalCheckinDays === "number" ? (
                  <span className="home-welcome-checkin">
                    <CalendarCheck2 size={11} aria-hidden="true" />
                    <span>累计打卡 {totalCheckinDays} 天</span>
                  </span>
                ) : null}
              </span>
            </span>
          </Link>
        </div>
      ) : (
        <div className="home-welcome-body is-guest">
          <p className="home-welcome-greeting">
            <Sparkles size={13} aria-hidden="true" />
            <span>欢迎来到三千牛棚！</span>
          </p>
          <p className="home-welcome-guest-copy">
            {authAvailable ? (
              <>
                <button
                  type="button"
                  className="home-welcome-inline-login"
                  onClick={openLogin}
                >
                  登录账号
                </button>
                后可领取专属 NIU ID 与牛棚荣誉，也可以继续游客浏览。
              </>
            ) : (
              "登录后可领取专属 NIU ID 与牛棚荣誉，也可以继续游客浏览。"
            )}
          </p>
        </div>
      )}
    </section>
  );
}
