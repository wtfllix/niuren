import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { files: ["deploy/community/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  { files: ["deploy/community/*.js"], rules: { "@next/next/no-location-assign-relative-destination": "off" } },
  globalIgnores([".next/**", ".local/**", "out/**", "coverage/**", "next-env.d.ts", "public/pubg/rangefinder/**"]),
]);
