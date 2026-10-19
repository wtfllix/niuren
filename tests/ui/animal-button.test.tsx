import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnimalButton } from "@/components/ui/animal-button";

describe("AnimalButton adapter", () => {
  it("keeps the native submit type and disables a loading button", () => {
    const html = renderToStaticMarkup(<AnimalButton htmlType="submit" loading>提交</AnimalButton>);
    expect(html).toContain('type="submit"');
    expect(html).toContain("disabled");
    expect(html).toContain('aria-busy="true"');
  });

  it("keeps a normal button clickable and does not mark it busy", () => {
    const html = renderToStaticMarkup(<AnimalButton htmlType="button">清除搜索</AnimalButton>);
    expect(html).toContain('type="button"');
    expect(html).not.toContain("aria-busy");
  });
});
