import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { readCustomCss } from "@pane-ade/config";
import { themeNamesOf } from "@pane-ade/core";
import { scaffoldPane } from "@pane-ade/loader";
import { loadPanes, type PanePackageRuntime } from "./panes.ts";

let dir: string;
let runtime: PanePackageRuntime | null = null;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-pane-themes-")));
});

afterEach(async () => {
  await runtime?.dispose();
  runtime = null;
  rmSync(dir, { recursive: true, force: true });
});

function paneWithTheme(id: string, themeName: string) {
  scaffoldPane({ configDir: dir, id });
  const folder = join(dir, "user-panes", id);
  const manifest = join(folder, "package.json");
  const json = JSON.parse(readFileSync(manifest, "utf8"));
  delete json["pane-ade"].css;
  json["pane-ade"].themes = [{ name: themeName, css: `./${id}.css`, scheme: "light" }];
  writeFileSync(manifest, JSON.stringify(json));
  writeFileSync(join(folder, `${id}.css`), `.${id}-rules {}`);
}

async function boot(config: object) {
  const path = join(dir, "config.json");
  writeFileSync(path, JSON.stringify(config));
  runtime = await loadPanes({ path });
  return loadPaneAdeConfig(
    { path, overrides: { database: join(dir, "pane-ade.db") } },
    runtime.composition,
  );
}

const configured = {
  ui: { themes: [{ name: "mine", css: "./mine.css", scheme: "light" }], defaultLight: "mine" },
};

describe("user pane themes", () => {
  test("a pane's own css joins every configured theme", async () => {
    writeFileSync(join(dir, "mine.css"), ".mine-rules {}");
    scaffoldPane({ configDir: dir, id: "notes" });
    writeFileSync(join(dir, "user-panes", "notes", "notes.css"), ".notes-rules {}");

    const config = await boot(configured);

    expect(readCustomCss(config, "light")?.css).toBe(".mine-rules {}\n.notes-rules {}");
  });

  test("a pane theme with an unused name is a theme of its own", async () => {
    paneWithTheme("notes", "notes-look");
    const config = await boot(configured);
    expect(themeNamesOf(config.sections.ui)).toEqual(["mine", "notes-look"]);
    expect(readCustomCss(config, "light", "notes-look")?.css).toBe(".notes-rules {}");
  });

  test("a pane theme named like a configured theme extends it", async () => {
    writeFileSync(join(dir, "mine.css"), ".mine-rules {}");
    paneWithTheme("notes", "mine");
    paneWithTheme("other", "mine");
    const config = await boot(configured);
    expect(themeNamesOf(config.sections.ui)).toEqual(["mine"]);
    expect(readCustomCss(config, "light")?.css).toBe(
      ".mine-rules {}\n.notes-rules {}\n.other-rules {}",
    );
  });
});
