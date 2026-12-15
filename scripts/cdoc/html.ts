import type { Unit } from "./scan";
import { buildTree, type TreeNode } from "./tree";

const STYLE = `
:root { color-scheme: light dark; --muted: #6b7280; --line: #d1d5db; --hit: #fde68a; }
body { font: 14px/1.5 system-ui, sans-serif; max-width: 70rem; margin: 2rem auto; padding: 0 1rem; }
nav a { margin-right: .75rem; }
.bar { position: sticky; top: 0; padding: .5rem 0; background: Canvas; border-bottom: 1px solid var(--line); }
button { font: inherit; margin-right: .5rem; }
ul { list-style: none; margin: 0; padding-left: 1.25rem; border-left: 1px solid var(--line); }
section > ul, section > details > ul { margin-left: .25rem; }
summary { cursor: pointer; }
li { margin: .15rem 0; }
.leaf { padding-left: 1rem; }
.n { color: var(--muted); margin-right: .35rem; font-variant-numeric: tabular-nums; }
code { color: var(--muted); font-size: 12px; }
.tag { border: 1px solid var(--line); border-radius: 999px; padding: 0 .4rem; font-size: 11px; color: var(--muted); }
.ref { font-style: italic; }
.flash > summary, .flash.leaf { background: var(--hit); color: #111; }
`;

const SCRIPT = `
const all = (open) => { document.querySelectorAll("details").forEach((d) => { d.open = open; }); };
document.getElementById("expand").onclick = () => all(true);
document.getElementById("collapse").onclick = () => {
  all(false);
  document.querySelectorAll("section > details").forEach((d) => { d.open = true; });
};
function reveal() {
  const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!el) return;
  for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === "DETAILS") p.open = true;
  document.querySelectorAll(".flash").forEach((f) => { f.classList.remove("flash"); });
  el.classList.add("flash");
  el.scrollIntoView({ block: "center" });
}
addEventListener("hashchange", reveal);
reveal();
`;

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slug(text: string): string {
  return text.replace(/[^a-z0-9]+/gi, "-");
}

function nodeId(rootId: string, number: string): string {
  return number === "" ? `root-${slug(rootId)}` : `${slug(rootId)}-n${slug(number)}`;
}

function label(node: TreeNode): string {
  const tags = node.unit.tags.map((t) => ` <span class="tag">#${esc(t)}</span>`).join("");
  const where = `${node.unit.file}:${node.unit.line}`;
  const number = node.number === "" ? "" : `<span class="n">${esc(node.number)}</span>`;
  return `${number}${esc(node.label)} <code title="${esc(where)}">${esc(node.unit.id)}</code>${tags}`;
}

function renderNode(rootId: string, node: TreeNode): string {
  const id = nodeId(rootId, node.number);
  if (node.backRef !== null) {
    const target = nodeId(rootId, node.backRef === "root" ? "" : node.backRef);
    return `<li><div class="leaf" id="${id}">${label(node)} <a class="ref" href="#${target}">↩ ${esc(node.backRef)}</a></div></li>`;
  }
  if (node.children.length === 0) {
    return `<li><div class="leaf" id="${id}">${label(node)}</div></li>`;
  }
  const inner = node.children.map((child) => renderNode(rootId, child)).join("\n");
  return `<li><details id="${id}"><summary>${label(node)}</summary><ul>\n${inner}\n</ul></details></li>`;
}

function renderRoot(units: ReadonlyMap<string, Unit>, rootId: string): string {
  const tree = buildTree(units, rootId);
  const inner = tree.children.map((child) => renderNode(rootId, child)).join("\n");
  const id = nodeId(rootId, "");
  return `<section><details open id="${id}"><summary><h2 style="display:inline">${esc(tree.label)} <code>${esc(rootId)}</code></h2></summary><ul>\n${inner}\n</ul></details></section>`;
}

/**
 * A single self-contained HTML page: one collapsible tree per root, no depth
 * limit. A unit already shown under a root links back to its first place, and
 * following the link opens every collapsed ancestor.
 */
export function renderHtml(
  units: ReadonlyMap<string, Unit>,
  rootIds: readonly string[],
  title: string,
): string {
  const nav = rootIds.map((id) => `<a href="#${nodeId(id, "")}">${esc(id)}</a>`).join("");
  const sections = rootIds.map((id) => renderRoot(units, id)).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head>
<body>
<h1>${esc(title)}</h1>
<div class="bar"><button type="button" id="expand">Expand all</button><button type="button" id="collapse">Collapse all</button><nav style="display:inline">${nav}</nav></div>
${sections}
<script>${SCRIPT}</script>
</body></html>
`;
}
