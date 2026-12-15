import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { builtinPaneIds } from "@pane-ade/composition";
import { scaffoldPane } from "@pane-ade/loader";
import { reportPanes } from "./pane-report.ts";
import { loadPanes, type PanePackageRuntime } from "./panes.ts";

let dir: string;
let runtime: PanePackageRuntime | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ade-pane-report-"));
});

afterEach(async () => {
  await runtime?.dispose();
  runtime = undefined;
  rmSync(dir, { recursive: true, force: true });
});

function configPath(panes: unknown): string {
  const path = join(dir, "config.json");
  writeFileSync(path, JSON.stringify({ userPanes: panes }));
  return path;
}

// @unit server.report-panes-test Agents see which panes loaded, which replaced a built-in and which failed
describe("reportPanes", () => {
  test("without a runtime it lists the built-ins, all loaded and none replaced", () => {
    const report = reportPanes(undefined);
    expect(report.map((entry) => entry.id)).toEqual([...builtinPaneIds()]);
    expect(report.every((entry) => entry.source === "builtin" && entry.loaded)).toBe(true);
    expect(report.every((entry) => entry.replacedBy === null && entry.errors.length === 0)).toBe(
      true,
    );
  });

  test("a selected slot pane is listed and marks its built-in as replaced", async () => {
    scaffoldPane({ configDir: dir, id: "my-explorer", slot: "explorer" });
    runtime = await loadPanes({ path: configPath({ slots: { explorer: "my-explorer" } }) });
    const report = reportPanes(runtime);
    expect(report.find((entry) => entry.id === "my-explorer")).toMatchObject({
      source: "user",
      slot: "explorer",
      loaded: true,
    });
    expect(report.find((entry) => entry.id === "explorer")?.replacedBy).toBe("my-explorer");
  });

  test("a pane that failed discovery is listed unloaded with its problem", async () => {
    mkdirSync(join(dir, "user-panes", "broken"), { recursive: true });
    writeFileSync(join(dir, "user-panes", "broken", "package.json"), "{}");
    runtime = await loadPanes({ path: configPath({}) });
    const broken = reportPanes(runtime).find((entry) => entry.id === "broken");
    expect(broken?.loaded).toBe(false);
    expect(broken?.errors[0]).toContain("skipped");
  });
});
