import type { Link } from "../find-links.ts";

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

interface HastParent {
  children?: HastNode[];
}

interface LinkOptions {
  /** The links a text holds; the renderer asks the kernel link model for its pane type. */
  find: (text: string) => readonly Link[];
}

/** The element a link span becomes; `Markdown` maps it to the clickable button. */
export const LINK_TAG = "pane-ade-link";

// A link already made (an anchor), a control, a fence and our own span are left as written.
const SKIPPED = new Set(["a", "button", "pre", LINK_TAG]);

// The link rides on its element, not in a property: react-markdown hands the element to the
// component as `node`, so nothing is serialized into the markup.
const linkOfNode = new WeakMap<object, Link>();

/** The link a `pane-ade-link` element carries, given the `node` its component received. */
export function linkOf(node: unknown): Link | undefined {
  return typeof node === "object" && node !== null ? linkOfNode.get(node) : undefined;
}

function split(text: string, links: readonly Link[]): HastNode[] {
  const out: HastNode[] = [];
  let at = 0;
  for (const link of links) {
    if (link.from > at) out.push({ type: "text", value: text.slice(at, link.from) });
    const element: HastNode = {
      type: "element",
      tagName: LINK_TAG,
      properties: {},
      children: [{ type: "text", value: text.slice(link.from, link.to) }],
    };
    linkOfNode.set(element, link);
    out.push(element);
    at = link.to;
  }
  if (at < text.length) out.push({ type: "text", value: text.slice(at) });
  return out;
}

function visit(parent: HastParent, find: LinkOptions["find"]): void {
  if (!parent.children) return;
  const next: HastNode[] = [];
  for (const child of parent.children) {
    if (child.type === "text" && child.value !== undefined) {
      const links = find(child.value);
      if (links.length === 0) next.push(child);
      else next.push(...split(child.value, links));
      continue;
    }
    if (child.type === "element" && !SKIPPED.has(child.tagName ?? "")) visit(child, find);
    next.push(child);
  }
  parent.children = next;
}

// @unit ui.markdown-links Turn the link patterns' matches in rendered text into links
// Each match of a configured pattern becomes a `pane-ade-link` element holding the
// link; the renderer maps that one element to the button. Text inside a link, a
// control or a code fence is left alone, and inline code is scanned like any text,
// so a path in backticks still links. No element needs its own override.
export function rehypeLinks(options: LinkOptions): (tree: HastParent) => void {
  return (tree) => {
    // @call ui.find-links-configured Find the links a text holds
    visit(tree, options.find);
  };
}
