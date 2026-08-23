"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { copy } from "@/lib/copy";

type NavigationItem = {
  label: string;
  href: string;
  kind: "static" | "interactive" | "external";
};

const navigationItems: readonly NavigationItem[] = [
  { label: copy.navigation.home, href: "/", kind: "static" },
  { label: copy.navigation.ranking, href: "/ranking", kind: "interactive" },
  { label: copy.navigation.say, href: "/say", kind: "interactive" },
  { label: copy.navigation.people, href: "/people", kind: "static" },
  { label: copy.navigation.stats, href: "/stats", kind: "static" },
  { label: copy.navigation.liveRoom, href: "https://www.huya.com/116864", kind: "external" },
  { label: copy.navigation.community, href: "https://kook.vip/2LFfNQ", kind: "external" },
] as const;

function isCurrentPath(pathname: string, href: string) {
  if (href === "/") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteNavigation() {
  const pathname = usePathname();

  return (
    <nav className="main-nav" aria-label={copy.accessibility.mainNavigationLabel}>
      {navigationItems.map((item) => {
        const current = item.kind !== "external" && isCurrentPath(pathname, item.href);
        if (current) {
          return (
            <span
              key={item.href}
              className={`nav-bubble is-${item.kind} is-current`}
              aria-current="page"
              title={item.kind === "interactive" ? "当前互动模块" : "当前浏览页面"}
            >
              <i aria-hidden="true" />
              {item.label}
            </span>
          );
        }
        if (item.kind === "external") {
          return (
            <a
              key={item.href}
              className="nav-bubble is-external"
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {item.label}<small aria-hidden="true">↗</small>
            </a>
          );
        }
        return (
          <Link
            key={item.href}
            className={`nav-bubble is-${item.kind}`}
            href={item.href}
            title={item.kind === "interactive" ? "互动模块" : undefined}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
