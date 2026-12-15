import { describe, expect, test } from "bun:test";
import { formatContextBlock } from "./context-block.ts";

describe("formatContextBlock", () => {
  test("names every PANE_ADE variable an agent in the pane carries", () => {
    const text = formatContextBlock({
      paneId: "p7",
      serverHost: "127.0.0.1",
      serverPort: 4780,
      workspaceRoot: "/srv/app",
    });
    expect(text).toContain("PANE_ADE=1\n");
    expect(text).toContain("PANE_ADE_PANE_ID=p7\n");
    expect(text).toContain("PANE_ADE_HOST=127.0.0.1\n");
    expect(text).toContain("PANE_ADE_PORT=4780\n");
    expect(text).toContain("Workspace folder: /srv/app");
  });

  test("leaves out the workspace line when the folder is unknown", () => {
    const text = formatContextBlock({ paneId: "p7", serverHost: "h", serverPort: 1 });
    expect(text).not.toContain("Workspace folder");
  });
});
