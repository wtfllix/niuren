import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Drawer, Modal } from "animal-island-ui";

describe("animal-island-ui SSR boundaries", () => {
  it("cannot render Drawer during SSR even while closed", () => {
    expect(() => renderToString(createElement(Drawer, { open: false }, "drawer"))).toThrow(/document/);
  });

  it("keeps a closed Modal SSR-safe and exposes the open-Modal risk", () => {
    expect(renderToString(createElement(Modal, { open: false }, "modal"))).toBe("");
    expect(() => renderToString(createElement(Modal, { open: true, title: "modal" }, "modal"))).toThrow(/document/);
  });
});
