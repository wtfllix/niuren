import { describe, expect, it } from "vitest";
import { resolveCompanionTheme } from "@/components/companion/companion-theme";

describe("companion theme preference", () => {
  it.each([true, false])("prefers a saved choice to system dark=%s", (systemDark) => {
    expect(resolveCompanionTheme("light", systemDark)).toBe("light");
    expect(resolveCompanionTheme("dark", systemDark)).toBe("dark");
  });
  it.each([null, undefined, "", "invalid"])("falls back to the system for %s", (saved) => {
    expect(resolveCompanionTheme(saved, true)).toBe("dark");
    expect(resolveCompanionTheme(saved, false)).toBe("light");
  });
});
