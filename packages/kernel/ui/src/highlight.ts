import { LanguageSupport } from "@codemirror/language";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import { loadLanguage } from "./language.ts";

export interface HighlightRun {
  text: string;
  token?: string;
}

const MAX_CHARS = 200_000;

// The token names are the stable vocabulary a theme styles (`data-token`).
const highlighter = tagHighlighter([
  { tag: tags.comment, class: "comment" },
  {
    tag: [
      tags.keyword,
      tags.controlKeyword,
      tags.operatorKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.modifier,
    ],
    class: "keyword",
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], class: "string" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], class: "number" },
  { tag: [tags.typeName, tags.className, tags.namespace], class: "type" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], class: "function" },
  { tag: [tags.propertyName, tags.attributeName], class: "property" },
  { tag: [tags.tagName, tags.heading], class: "tag" },
  { tag: [tags.operator, tags.punctuation], class: "punctuation" },
  { tag: [tags.meta, tags.processingInstruction], class: "meta" },
]);

// @unit ui.highlight-lines Split a file's text into lines of syntax-classed runs
// Resolves to undefined when the file has no grammar or is too large, so the caller shows it plain.
export async function highlightLines(
  path: string,
  text: string,
): Promise<HighlightRun[][] | undefined> {
  if (text.length > MAX_CHARS) return undefined;
  // @call ui.load-language Find the grammar for the path
  const support = await loadLanguage(path);
  if (!(support instanceof LanguageSupport)) return undefined;
  const tree = support.language.parser.parse(text);
  const ranges: { from: number; to: number; token: string }[] = [];
  highlightTree(tree, highlighter, (from, to, token) => ranges.push({ from, to, token }));

  let next = 0;
  let lineStart = 0;
  return text.split("\n").map((line) => {
    const lineEnd = lineStart + line.length;
    const runs: HighlightRun[] = [];
    let at = lineStart;
    // NOTE: A range can span lines (a block comment): it stays current until its end passes.
    while (next < ranges.length && (ranges[next]?.from ?? Infinity) < lineEnd) {
      const range = ranges[next];
      if (!range) break;
      const from = Math.max(range.from, at);
      const to = Math.min(range.to, lineEnd);
      if (from > at) runs.push({ text: text.slice(at, from) });
      if (to > from) runs.push({ text: text.slice(from, to), token: range.token });
      at = Math.max(at, to);
      if (range.to > lineEnd) break;
      next++;
    }
    if (at < lineEnd) runs.push({ text: text.slice(at, lineEnd) });
    lineStart = lineEnd + 1;
    return runs;
  });
}
