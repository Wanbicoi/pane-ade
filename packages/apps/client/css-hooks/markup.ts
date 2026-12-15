/*
 * Reduces rendered markup to the part a stylesheet author selects on: every
 * element that carries `data-pane-ade-slot`, with its tag, its `data-*` attributes
 * and a short text sample. Elements without a slot are transparent (their
 * children are hoisted), and the guts of an `svg` that carry no slot are dropped, so utility
 * classes, ids, handlers and icon paths never reach the doc.
 */

const VOID = new Set(["input", "img", "br", "hr", "meta", "link", "source", "wbr"]);
const TOKEN = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
const ATTRIBUTE = /([^\s=]+)(?:="([^"]*)")?/g;
const TEXT_LIMIT = 40;
/** Library bookkeeping (ids, measured sizes) that is neither stable nor styleable. */
const NOISE =
  /^data-(rootownerid|panel|panel-id|panel-size|panel-group|panel-group-id|resize-handle|panel-resize-handle-id|panel-resize-handle-enabled)$/;

interface Node {
  tag: string;
  slot: string | null;
  attributes: [string, string][];
  children: (Node | string)[];
}

function decode(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function parse(markup: string): Node {
  const root: Node = { tag: "#root", slot: null, attributes: [], children: [] };
  const stack: Node[] = [root];
  for (const match of markup.matchAll(TOKEN)) {
    const [, closing, tag, rawAttributes, selfClosing, text] = match;
    const top = stack.at(-1) ?? root;
    if (text !== undefined) {
      const trimmed = decode(text).replace(/\s+/g, " ").trim();
      if (trimmed) top.children.push(trimmed);
    } else if (closing) {
      if (stack.length > 1) stack.pop();
    } else if (tag) {
      const attributes: [string, string][] = [];
      for (const attribute of (rawAttributes ?? "").matchAll(ATTRIBUTE)) {
        const [, name, value] = attribute;
        if (!name) continue;
        // NOTE: A button's title is the only thing telling icon-only buttons apart.
        const kept =
          (name.startsWith("data-") && !NOISE.test(name)) || (name === "title" && tag === "button");
        if (kept) attributes.push([name, decode(value ?? "")]);
      }
      const slot = attributes.find(([name]) => name === "data-pane-ade-slot")?.[1] ?? null;
      const node: Node = { tag, slot, attributes, children: [] };
      top.children.push(node);
      if (!selfClosing && !VOID.has(tag)) stack.push(node);
    }
  }
  return root;
}

function visible(children: (Node | string)[]): (Node | string)[] {
  const out: (Node | string)[] = [];
  for (const child of children) {
    if (typeof child === "string") out.push(child);
    else if (child.slot !== null) out.push(child);
    else if (child.tag !== "svg") out.push(...visible(child.children));
  }
  return out;
}

function open(node: Node): string {
  const attributes = node.attributes
    .sort(([a], [b]) => Number(b === "data-pane-ade-slot") - Number(a === "data-pane-ade-slot"))
    .map(([name, value]) => (value === "" ? name : `${name}="${value}"`));
  return `<${[node.tag, ...attributes].join(" ")}>`;
}

interface Printer {
  fold: ReadonlySet<string>;
  slots: Set<string>;
  lines: string[];
}

function print(node: Node, depth: number, out: Printer): void {
  const { lines } = out;
  const pad = "  ".repeat(depth);
  if (node.slot) out.slots.add(node.slot);
  if (node.slot && out.fold.has(node.slot)) {
    lines.push(`${pad}${open(node)}…</${node.tag}>`);
    return;
  }
  const children = visible(node.children);
  if (children.length === 0) {
    lines.push(`${pad}${open(node).replace(/>$/, " />")}`);
    return;
  }
  const only = children[0];
  if (children.length === 1 && typeof only === "string") {
    const text = only.length > TEXT_LIMIT ? `${only.slice(0, TEXT_LIMIT - 1)}…` : only;
    lines.push(`${pad}${open(node)}${text}</${node.tag}>`);
    return;
  }
  lines.push(`${pad}${open(node)}`);
  for (const child of children) {
    if (typeof child === "string") {
      const text = child.length > TEXT_LIMIT ? `${child.slice(0, TEXT_LIMIT - 1)}…` : child;
      lines.push(`${pad}  ${text}`);
    } else print(child, depth + 1, out);
  }
  lines.push(`${pad}</${node.tag}>`);
}

interface Skeleton {
  html: string;
  slots: ReadonlySet<string>;
}

interface SkeletonOptions {
  fold?: readonly string[];
  from?: string;
}

function find(children: (Node | string)[], slot: string, found: Node[]): void {
  for (const child of children) {
    if (typeof child === "string") continue;
    if (child.slot === slot) found.push(child);
    else find(child.children, slot, found);
  }
}

export function skeleton(markup: string, options: SkeletonOptions = {}): Skeleton {
  const out: Printer = { fold: new Set(options.fold), slots: new Set(), lines: [] };
  const root = parse(markup);
  let roots = visible(root.children);
  if (options.from) {
    const found: Node[] = [];
    find(root.children, options.from, found);
    roots = found;
  }
  for (const child of roots) if (typeof child !== "string") print(child, 0, out);
  return { html: out.lines.join("\n"), slots: out.slots };
}
