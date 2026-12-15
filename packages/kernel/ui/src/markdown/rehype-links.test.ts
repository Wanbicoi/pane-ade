import { describe, expect, test } from "bun:test";
import type { Link } from "../find-links.ts";
import { LINK_TAG, linkOf, rehypeLinks } from "./rehype-links.ts";

interface N {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: N[];
}

const text = (value: string): N => ({ type: "text", value });
const el = (tagName: string, children: N[] = []): N => ({ type: "element", tagName, children });

/** A finder for the ticket pattern, shaped like what the kernel link model returns. */
function find(source: string): Link[] {
  return [...source.matchAll(/[A-Z]{2,}-\d+/g)].map((m) => ({
    from: m.index ?? 0,
    to: (m.index ?? 0) + m[0].length,
    text: m[0],
    command: "test.open",
    placement: "split",
    args: { query: m[0] },
  }));
}

function run(children: N[]): N[] {
  const tree = { children };
  rehypeLinks({ find })(tree);
  return tree.children;
}

function shape(nodes: N[]): unknown[] {
  return nodes.map((n) =>
    n.type === "text" ? n.value : [n.tagName, ...(n.children ? shape(n.children) : [])],
  );
}

describe("rehypeLinks", () => {
  test("splits a text node around each match", () => {
    expect(shape(run([el("p", [text("Fixed PROJ-12 and PROJ-13.")])]))).toEqual([
      ["p", "Fixed ", [LINK_TAG, "PROJ-12"], " and ", [LINK_TAG, "PROJ-13"], "."],
    ]);
  });

  test("scans every text-bearing element, a table header included", () => {
    const out = run([el("table", [el("thead", [el("tr", [el("th", [text("See PROJ-1")])])])])]);
    expect(JSON.stringify(shape(out))).toContain(LINK_TAG);
  });

  test("scans inline code but not a fence", () => {
    const inline = run([el("p", [el("code", [text("PROJ-7")])])]);
    expect(JSON.stringify(shape(inline))).toContain(LINK_TAG);
    const fenced = run([el("pre", [el("code", [text("PROJ-7")])])]);
    expect(JSON.stringify(shape(fenced))).not.toContain(LINK_TAG);
  });

  test("leaves text inside an existing link or a button as written", () => {
    const out = run([el("p", [el("a", [text("PROJ-2")]), el("button", [text("PROJ-3")])])]);
    expect(JSON.stringify(shape(out))).not.toContain(LINK_TAG);
  });

  test("a link element carries its link for the component", () => {
    const [p] = run([el("p", [text("PROJ-12")])]);
    const link = linkOf(p?.children?.[0]);
    expect(link?.command).toBe("test.open");
    expect(link?.args).toEqual({ query: "PROJ-12" });
  });

  test("a node that is no link element has no link", () => {
    expect(linkOf(el("p"))).toBeUndefined();
    expect(linkOf(undefined)).toBeUndefined();
  });

  test("leaves a text with no match untouched", () => {
    expect(shape(run([el("p", [text("nothing here")])]))).toEqual([["p", "nothing here"]]);
  });
});
