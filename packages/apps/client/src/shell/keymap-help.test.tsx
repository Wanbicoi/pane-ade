import { describe, expect, test } from "bun:test";
import { KeymapHelp } from "@pane-ade/shell";
import type { KeymapConfig } from "@pane-ade/ui";
import { createClientRuntime } from "@pane-ade/ui/host";
import { renderToStaticMarkup } from "react-dom/server";
import { withClient } from "../../css-hooks/shell.tsx";

const CONFIG: KeymapConfig = {
  leader: "ctrl+a",
  timeoutMs: 800,
  bindings: { "ctrl+a h": { command: "pane.focusLeft" } },
};

describe("the keymap overlay", () => {
  createClientRuntime([]);
  const html = renderToStaticMarkup(withClient(<KeymapHelp config={CONFIG} />));

  test("is a modal dialog named by its title", () => {
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    const labelId = /aria-labelledby="([^"]+)"/.exec(html)?.[1] ?? "";
    expect(labelId).not.toBe("");
    expect(html).toContain(`id="${labelId}"`);
  });

  test("keeps a visible close control with a name", () => {
    expect(html).toContain("close");
  });
});
