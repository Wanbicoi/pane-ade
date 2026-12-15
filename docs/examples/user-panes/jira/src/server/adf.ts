import { fromADF } from "mdast-util-from-adf";
import { gfmToMarkdown } from "mdast-util-gfm";
import { toMarkdown } from "mdast-util-to-markdown";

// The GFM serializer's autolink rule escapes a dot after a `w` or a `@` in plain text, so
// `overview.png` came out as `overview\.png`. Only that rule goes: the table, strikethrough and
// task-list syntax stay, and a bare web address still reads as a link.
const GFM_SYNTAX = (gfmToMarkdown().extensions ?? []).filter(
  (extension) => !extension.unsafe?.some((rule) => rule.character === "@"),
);

// The node types mdast-util-from-adf maps. It throws on any other type, so a type outside this
// set (status, placeholder, a type Jira adds later) is kept as its plain text instead.
const SUPPORTED = new Set([
  "doc",
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "codeBlock",
  "blockquote",
  "rule",
  "bodiedRule",
  "table",
  "tableRow",
  "tableHeader",
  "tableCell",
  "text",
  "hardBreak",
  "mediaSingle",
  "mediaGroup",
  "media",
  "mention",
  "emoji",
  "inlineCard",
  "blockCard",
  "embedCard",
  "date",
  "panel",
  "expand",
  "nestedExpand",
  "taskList",
  "taskItem",
  "decisionList",
  "decisionItem",
  "layoutSection",
  "layoutColumn",
  "bodiedExtension",
  "extension",
  "inlineExtension",
  "bodiedSyncBlock",
]);

// Nodes whose text runs inline: a run of them in a block container is wrapped in a paragraph.
const INLINE = new Set(["text", "hardBreak", "mention", "emoji", "inlineCard", "date"]);

// Nodes whose children are inline already, so they take no paragraph wrapper.
const INLINE_CONTAINERS = new Set([
  "paragraph",
  "heading",
  "taskItem",
  "decisionItem",
  "codeBlock",
]);

type Json = Record<string, unknown>;

function isNode(value: unknown): value is Json & { type: string } {
  return typeof value === "object" && value !== null && typeof (value as Json).type === "string";
}

function childrenOf(node: Json): unknown[] {
  return Array.isArray(node.content) ? node.content : [];
}

function attrsOf(node: Json): Json {
  return typeof node.attrs === "object" && node.attrs !== null ? (node.attrs as Json) : {};
}

/** The text of a node the converter cannot map: its own text, or its children's joined. */
function plainText(node: unknown): string {
  if (!isNode(node)) return "";
  const attrs = attrsOf(node);
  switch (node.type) {
    case "text":
      return typeof node.text === "string" ? node.text : "";
    case "hardBreak":
      return " ";
    case "status":
    case "mention":
      return typeof attrs.text === "string" ? attrs.text.replace(/^@/, "") : "";
    case "emoji":
      return typeof attrs.text === "string" ? attrs.text : String(attrs.shortName ?? "");
    default:
      return childrenOf(node).map(plainText).join(" ");
  }
}

/** Wrap each run of inline nodes in a paragraph, so a block container never holds bare text. */
function wrapInlineRuns(children: Json[]): Json[] {
  const out: Json[] = [];
  let run: Json[] = [];
  const flush = () => {
    if (run.length > 0) out.push({ type: "paragraph", content: run });
    run = [];
  };
  for (const child of children) {
    if (INLINE.has(String(child.type))) run.push(child);
    else {
      flush();
      out.push(child);
    }
  }
  flush();
  return out;
}

// A media node names its file only by the `alt` Jira writes (its id is the media service's, not the
// attachment's), so a node whose `alt` is an attachment's file name gets that attachment's id; the
// converter then writes it into the marker it leaves where the node was (see placeMediaMarkers).
const ATTACHMENT_MARK = "attachment:";

// The mention's text already carries its `@`; the converter adds one, so it is removed here.
function sanitize(node: Json, mediaIds: ReadonlyMap<string, string>): Json {
  const attrs = attrsOf(node);
  const out: Json = { ...node, attrs: attrsOf(node) };
  if (node.type === "media") {
    const id = typeof attrs.alt === "string" ? mediaIds.get(attrs.alt) : undefined;
    if (id !== undefined) out.attrs = { type: "file", id: `${ATTACHMENT_MARK}${id}` };
  }
  if (node.type === "mention") {
    // A mention without a name is written by its id, so the text never reads `@undefined`.
    const name =
      typeof attrs.text === "string" ? attrs.text.replace(/^@/, "") : String(attrs.id ?? "user");
    out.attrs = { ...attrs, text: name };
  }
  const children = childrenOf(node)
    .filter(isNode)
    .map((child): Json => {
      if (SUPPORTED.has(child.type)) return sanitize(child, mediaIds);
      return { type: "text", text: plainText(child) };
    });
  out.content = INLINE_CONTAINERS.has(String(node.type)) ? children : wrapInlineRuns(children);
  return out;
}

/** An image or video attachment: the id the server serves its bytes under, and the name the text uses. */
export interface ImageRef {
  readonly id: string;
  readonly filename: string;
}

interface MdNode {
  type: string;
  children?: MdNode[];
  value?: string;
  [key: string]: unknown;
}

function paragraphText(node: MdNode): string {
  return (node.children ?? [])
    .filter((child) => child.type === "text")
    .map((child) => child.value ?? "")
    .join("");
}

function attachmentParagraph(image: ImageRef): MdNode {
  return {
    type: "paragraph",
    children: [{ type: "image", url: `attachment/${image.id}`, alt: image.filename, title: null }],
  };
}

const MEDIA_MARKER = /^<!-- media: \w+ (.*) -->$/;

// The converter leaves `<!-- media: file <id> -->` where a media node was. A marker carrying an
// attachment's id becomes that image or video, in place; any other is dropped, since the Markdown
// component shows no HTML and Jira's own media ids name nothing the pane can load.
function withMediaMarkers(
  node: MdNode,
  images: readonly ImageRef[],
  placedBefore: ReadonlySet<string>,
): { node: MdNode; placed: ReadonlySet<string> } {
  if (!node.children) return { node, placed: placedBefore };
  const placed = new Set(placedBefore);
  const children: MdNode[] = [];
  for (const child of node.children) {
    const key = child.type === "html" ? MEDIA_MARKER.exec(child.value ?? "")?.[1] : undefined;
    if (key === undefined) {
      const inner = withMediaMarkers(child, images, placed);
      for (const id of inner.placed) placed.add(id);
      children.push(inner.node);
      continue;
    }
    const image = key.startsWith(ATTACHMENT_MARK)
      ? images.find((candidate) => candidate.id === key.slice(ATTACHMENT_MARK.length))
      : undefined;
    if (image === undefined || placed.has(image.id)) continue;
    placed.add(image.id);
    children.push(attachmentParagraph(image));
  }
  return { node: { ...node, children }, placed };
}

// The image or video goes in a paragraph right after the first paragraph that names its file, so it
// sits where the text talks about it. One no paragraph names is left out of the description; the
// attachments table lists it. The client shows a video for a video attachment.
function placeImages(node: MdNode, images: readonly ImageRef[], placed: Set<string>): void {
  if (!node.children) return;
  const out: MdNode[] = [];
  for (const child of node.children) {
    placeImages(child, images, placed);
    out.push(child);
    if (child.type !== "paragraph") continue;
    const text = paragraphText(child);
    for (const image of images) {
      if (placed.has(image.id) || !text.includes(image.filename)) continue;
      placed.add(image.id);
      out.push(attachmentParagraph(image));
    }
  }
  node.children = out;
}

/**
 * Convert an Atlassian Document Format description to Markdown, with the shared GFM syntax the
 * Markdown component reads. Headings, lists, code, tables, links and marks keep their form. An
 * image or video the description embeds shows where it is embedded; any other one is placed under
 * the first paragraph that names its file. An empty or non-document value gives an empty string.
 */
export function adfToMarkdown(doc: unknown, images: readonly ImageRef[] = []): string {
  if (!isNode(doc) || doc.type !== "doc") return "";
  try {
    const mediaIds = new Map(images.map((image) => [image.filename, image.id]));
    const converted = fromADF(sanitize(doc, mediaIds) as never) as unknown as MdNode;
    const { node: tree, placed } = withMediaMarkers(converted, images, new Set());
    placeImages(tree, images, new Set(placed));
    return toMarkdown(tree as never, { extensions: GFM_SYNTAX }).trim();
  } catch {
    // A node the converter cannot read keeps the document's text, so the field still shows.
    return plainText(doc).trim();
  }
}
