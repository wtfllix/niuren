import type { NextConfig } from "next";
import { AUDIO_ROUTE_BASES } from "./lib/audio-sources";

const isDev = process.env.NODE_ENV === "development";
const scriptSources = ["'self'", "'unsafe-inline'", "https://static.cloudflareinsights.com"];
const audioSources = AUDIO_ROUTE_BASES.filter(Boolean);

if (isDev) scriptSources.push("'unsafe-eval'");

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scriptSources.join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://cloudflareinsights.com",
  `media-src 'self' ${audioSources.join(" ")}`,
  "frame-src https://music.163.com https://*.music.163.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://niu123.net https://www.niu123.net",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  ...(isDev
    ? []
    : [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains; preload",
        },
      ]),
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "10.0.0.110"],
  output: "standalone",
  serverExternalPackages: ["ffmpeg-static", "pg"],
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    useTypeScriptCli: false,
    webpackBuildWorker: false,
  },
  // Type safety remains a hard build gate in package.json. Next 16.3's internal
  // --showConfig parser is bypassed here because it fails in restricted runners.
  typescript: {
    ignoreBuildErrors: true,
  },
  async redirects() {
    return [{
      source: "/pubg/rangefinder",
      destination: "/pubg/rangefinder/index.html",
      permanent: false,
    }, {
      source: "/games/swing",
      destination: "/games/swing/index.html",
      permanent: false,
    }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      ...["/danmu/audit/:path*", "/api/v1/danmu/audit/:path*"].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
      {
        source: "/test/huya",
        headers: [{
          key: "Content-Security-Policy",
          value: contentSecurityPolicy.replace(
            "frame-src https://music.163.com https://*.music.163.com",
            "frame-src https://music.163.com https://*.music.163.com https://liveshare.huya.com",
          ),
        }],
      },
      {
        source: "/pubg/rangefinder/assets/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000, immutable" }],
      },
      {
        source: "/games/merge-calf/:folder(audio|music|heads)/:path+",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000, immutable" }],
      },
      {
        source: "/audio/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000, immutable" }],
      },
      {
        source: "/videos/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
