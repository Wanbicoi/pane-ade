import { describe, expect, test } from "bun:test";
import { rehypeSections } from "./rehype-sections.ts";

interface N {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: N[];
}

const el = (tagName: string, children: N[] = []): N => ({ type: "element", tagName, children });

function shape(nodes: N[]): unknown[] {
  return nodes.map((n) => (n.children?.length ? [n.tagName, shape(n.children)] : n.tagName));
}

function run(children: N[]): unknown[] {
  const tree = { children };
  rehypeSections()(tree);
  return shape(tree.children);
}

describe("rehypeSections", () => {
  test("keeps a document without headings flat", () => {
    expect(run([el("p"), el("ul")])).toEqual(["p", "ul"]);
  });

  test("nests content under its heading by level", () => {
    const out = run([el("h1"), el("p"), el("h2"), el("p"), el("h3"), el("p"), el("h2"), el("p")]);
    expect(out).toEqual([
      "h1",
      [
        "section",
        ["p", "h2", ["section", ["p", "h3", ["section", ["p"]]]], "h2", ["section", ["p"]]],
      ],
    ]);
  });

  test("drops the section of a heading with no content", () => {
    expect(run([el("h2"), el("h2"), el("p")])).toEqual(["h2", "h2", ["section", ["p"]]]);
  });

  test("closes a deeper section when a higher heading follows", () => {
    expect(run([el("h3"), el("p"), el("h1"), el("p")])).toEqual([
      "h3",
      ["section", ["p"]],
      "h1",
      ["section", ["p"]],
    ]);
  });

  test("marks the section with its slot", () => {
    const tree = { children: [el("h1"), el("p")] };
    rehypeSections()(tree);
    expect(tree.children[1]?.properties).toEqual({ dataPaneAdeSlot: "markdown-section" });
  });
});
