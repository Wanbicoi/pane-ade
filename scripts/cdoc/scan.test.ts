import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { coverage } from "./coverage";
import { renderHtml } from "./html";
import { scan, splitTags } from "./scan";
import { renderTree } from "./tree";

let root = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cdoc-"));
  mkdirSync(join(root, "src"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function run(source: string) {
  writeFileSync(join(root, "src", "a.tsx"), source);
  return scan(root, [{ path: "src", prefix: "demo" }]);
}

describe("splitTags", () => {
  test("takes trailing #words only", () => {
    expect(splitTags("Open the #1 file #io #fast")).toEqual({
      description: "Open the #1 file",
      tags: ["io", "fast"],
    });
  });
});

describe("scan", () => {
  test("reads units, tags, and calls owned by the innermost unit", () => {
    const { units, problems } = run(`
// @unit demo.outer Do the outer thing #core
// prose line, ignored
export function outer() {
  // @call demo.inner Run the inner part
  inner();
  // @unit demo.nested Nested helper
  const nested = () => {
    // @call demo.inner
    inner();
  };
}

// @unit demo.inner Inner work
function inner() {}

export const view = () => (
  <div>
    {/* @unit demo.jsx Never a unit here */}
  </div>
);
`);
    expect(problems.map((p) => p.message)).toEqual(["@unit demo.jsx is not above a declaration"]);
    expect(units.get("demo.outer")?.tags).toEqual(["core"]);
    expect(units.get("demo.outer")?.calls.map((c) => c.target)).toEqual(["demo.inner"]);
    expect(units.get("demo.nested")?.calls.map((c) => c.description)).toEqual([""]);
  });

  test("reports bad names, prefixes, duplicates and dangling calls", () => {
    const { problems } = run(`
// @unit Demo.Bad Wrong case
function a() {}

// @unit other.name Wrong prefix
function b() {}

// @unit demo.dup One
function c() {}

// @unit demo.dup Two
function d() {}

// @unit demo.caller Calls nothing real
function f() {
  // @call demo.missing Nowhere
}

// @call demo.dup Floating
const x = 1;

// @unit demo.blank Detached

function e() {}
`);
    expect(problems.map((p) => p.message)).toEqual([
      '@unit id "Demo.Bad" must be lower-case dotted',
      '@unit other.name must start with "demo."',
      "@unit demo.blank is not above a declaration",
      "@call demo.dup is outside any @unit",
      "duplicate @unit demo.dup (first at src/a.tsx:8)",
      "@call target demo.missing is not a @unit",
    ]);
  });

  test("accepts block-comment and JSX call syntax", () => {
    const { units, problems } = run(`
/* @unit demo.block Block comment unit */
export function View() {
  return (
    <main>
      {/* @call demo.leaf Render the leaf */}
      <Leaf />
    </main>
  );
}

// @unit demo.leaf Leaf
function Leaf() { return null; }
`);
    expect(problems).toEqual([]);
    expect(units.get("demo.block")?.calls.map((c) => c.target)).toEqual(["demo.leaf"]);
  });
});

describe("renderTree", () => {
  test("numbers children and points repeats back", () => {
    const { units } = run(`
// @unit demo.root Root
function root() {
  // @call demo.a First
  // @call demo.b Second
  // @call demo.a Again
}
// @unit demo.a A
function a() {
  // @call demo.b
}
// @unit demo.b B desc
function b() {}
`);
    expect(renderTree(units, "demo.root", 20)).toBe(
      [
        "Root (./src/a.tsx:2)",
        "├── 1. First (./src/a.tsx:8)",
        "│   └── 1.1. B desc (./src/a.tsx:12)",
        "├── 2. Second *(1.1.)* (./src/a.tsx:12)",
        "└── 3. Again *(1.)* (./src/a.tsx:8)",
      ].join("\n"),
    );
  });
});

describe("renderHtml", () => {
  test("nests without a depth limit and links repeats back to the first place", () => {
    const { units } = run(`
// @unit demo.root Root <b>
function root() {
  // @call demo.a First
}
// @unit demo.a A #x
function a() {
  // @call demo.b
}
// @unit demo.b B
function b() {
  // @call demo.a Recurse
}
`);
    const html = renderHtml(units, ["demo.root"], "T");
    expect(html).toContain("Root &lt;b&gt;");
    expect(html).toContain('id="demo-root-n1-1-"');
    expect(html).toContain('href="#demo-root-n1-"');
    expect(html).toContain('<span class="tag">#x</span>');
  });
});

describe("coverage", () => {
  test("counts annotated exports and lists the rest", () => {
    writeFileSync(
      join(root, "src", "a.ts"),
      [
        "// @unit demo.one One",
        "export function one() {}",
        "",
        "export function two() {}",
        "",
        "export const three = () => 1;",
        "",
        "export class Svc {",
        "  // @unit demo.run Run",
        "  run() {}",
        "  stop() {}",
        "  private hidden() {}",
        "}",
        "",
        "function notExported() {}",
        "",
      ].join("\n"),
    );
    const [row] = coverage(root, [{ path: "src", prefix: "demo" }]);
    expect(row?.annotated).toBe(2);
    expect(row?.gaps.map((g) => g.name)).toEqual(["two", "three", "Svc.stop"]);
  });
});
