import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PaneDescriptor } from "./discover.ts";
import {
  builtinIconNames,
  iconsDefinedIn,
  undefinedIcons,
  undefinedIconsMessage,
} from "./icons.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function pane(files: Record<string, string>, own: { css?: string; theme?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pane-icons-"));
  roots.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  const descriptor: PaneDescriptor = {
    dir,
    id: "icons",
    version: "0.0.0",
    slot: null,
    contract: { major: 1, minor: 0 },
    capabilities: [],
    css: own.css === undefined ? undefined : join(dir, own.css),
    themes:
      own.theme === undefined ? [] : [{ name: "mine", css: join(dir, own.theme), scheme: "dark" }],
    provides: [],
    requires: [],
    shared: join(dir, "src/shared/index.ts"),
    server: null,
    client: null,
  };
  return descriptor;
}

const BUILTIN = new Set(["plus", "x"]);

// The icon generator reads every source file under packages/ for icon names, so a fixture builds
// its source at run time instead of spelling a literal icon property, which would add that name to every theme.
const viewIcon = (name: string) => `const view = { icon: "${name}" };`;
const jsxIcon = (name: string) => `<Icon name="${name}" />`;

// @unit loader.undefined-icons-test A pane's icon names are checked against the themes and its own css
describe("icons a pane uses", () => {
  test("a name no theme and no pane css defines is reported", () => {
    const descriptor = pane({
      "src/client/index.tsx": `${viewIcon("inbox")} ${jsxIcon("plus")}`,
    });
    expect(undefinedIcons(descriptor, BUILTIN)).toEqual(["inbox"]);
  });

  test("a name the pane's own css defines is valid", () => {
    const descriptor = pane({ "src/client/index.tsx": viewIcon("inbox") }, { css: "inbox.css" });
    writeFileSync(join(descriptor.dir, "inbox.css"), '[data-icon="inbox"] { --icon: url(x); }');
    expect(undefinedIcons(descriptor, BUILTIN)).toEqual([]);
  });

  test("a name a theme the pane ships defines is valid", () => {
    const descriptor = pane({ "src/shared/index.ts": viewIcon("tray") }, { theme: "mine.css" });
    writeFileSync(join(descriptor.dir, "mine.css"), '[data-icon="tray"] { --icon: url(x); }');
    expect(undefinedIcons(descriptor, BUILTIN)).toEqual([]);
  });

  test("test files and a missing src folder are not read", () => {
    expect(undefinedIcons(pane({}), BUILTIN)).toEqual([]);
    const descriptor = pane({ "src/a.test.ts": viewIcon("nope") });
    expect(undefinedIcons(descriptor, BUILTIN)).toEqual([]);
  });

  test("the message names every icon and the two ways out", () => {
    const text = undefinedIconsMessage(["a", "b"]);
    expect(text).toContain('"a", "b" are defined by no built-in theme');
    expect(text).toContain("pane-ade ref icons");
    expect(text).toContain('[data-icon="name"]');
  });
});

describe("icon names in css", () => {
  test("iconsDefinedIn reads one name per data-icon rule", () => {
    const css = '[data-icon="a"] { --icon: 1 }\n.x [data-icon="b-c"] { --icon: 2 }\n.plain {}';
    expect([...iconsDefinedIn(css)]).toEqual(["a", "b-c"]);
  });

  test("builtinIconNames joins every theme, sorted and without repeats", () => {
    const names = builtinIconNames({
      "tui/a": '[data-icon="y"] {}[data-icon="x"] {}',
      "minimal/a": '[data-icon="x"] {}[data-icon="z"] {}',
    });
    expect(names).toEqual(["x", "y", "z"]);
  });
});
