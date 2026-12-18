/** A textarea's text and selection; every formatter takes one and returns the next. */
export interface Edit {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Wraps the selection in `before`/`after`, or unwraps it when it is already wrapped. */
export function wrap(edit: Edit, before: string, after: string, placeholder: string): Edit {
  const { text, start, end } = edit;
  const selected = text.slice(start, end);
  // "*" inside "**" is bold's marker, not italic's: the marker must not continue outward.
  const lone =
    before !== after.charAt(0) ||
    (text.charAt(start - before.length - 1) !== before.charAt(0) &&
      text.charAt(end + after.length) !== after.charAt(0));
  if (
    lone &&
    text.slice(start - before.length, start) === before &&
    text.slice(end, end + after.length) === after
  ) {
    return {
      text: text.slice(0, start - before.length) + selected + text.slice(end + after.length),
      start: start - before.length,
      end: end - before.length,
    };
  }
  const inner = selected === "" ? placeholder : selected;
  return {
    text: text.slice(0, start) + before + inner + after + text.slice(end),
    start: start + before.length,
    end: start + before.length + inner.length,
  };
}

/** Puts `prefix` on every selected line, or takes it off when each already has it. */
export function prefixLines(edit: Edit, prefix: string): Edit {
  const { text, start, end } = edit;
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const stop = text.indexOf("\n", end);
  const to = stop === -1 ? text.length : stop;
  const lines = text.slice(from, to).split("\n");
  const all = lines.every((line) => line.startsWith(prefix));
  const next = lines.map((line) => (all ? line.slice(prefix.length) : prefix + line)).join("\n");
  return {
    text: text.slice(0, from) + next + text.slice(to),
    start: from,
    end: from + next.length,
  };
}

/** A link whose label is the selection and whose address is left selected for typing. */
export function link(edit: Edit): Edit {
  const { text, start, end } = edit;
  const label = text.slice(start, end) || "text";
  const url = "https://";
  const urlStart = start + label.length + 3;
  return {
    text: `${text.slice(0, start)}[${label}](${url})${text.slice(end)}`,
    start: urlStart,
    end: urlStart + url.length,
  };
}

/** Puts `snippet` on its own lines after the selection and selects `pick` inside it. */
export function insertBlock(edit: Edit, snippet: string, pick: string): Edit {
  const { text, end } = edit;
  const lineEnd = text.indexOf("\n", end) === -1 ? text.length : text.indexOf("\n", end);
  const lead = lineEnd === 0 || text.slice(0, lineEnd).endsWith("\n") ? "" : "\n";
  const at = lineEnd + lead.length;
  const next = `${text.slice(0, lineEnd)}${lead}${snippet}${text.slice(lineEnd)}`;
  const offset = at + Math.max(0, snippet.indexOf(pick));
  return { text: next, start: offset, end: offset + pick.length };
}

/** The selection (or a placeholder) in a fenced code block. */
export function fence(edit: Edit): Edit {
  const { text, start, end } = edit;
  const code = text.slice(start, end) || "code";
  const open = start === 0 || text.charAt(start - 1) === "\n" ? "" : "\n";
  const before = `${open}\`\`\`\n`;
  return {
    text: `${text.slice(0, start)}${before}${code}\n\`\`\`\n${text.slice(end)}`,
    start: start + before.length,
    end: start + before.length + code.length,
  };
}

const LIST_ITEM = /^(\s*)(?:(\d+)\. |([-*] )(\[[ x]\] )?|(> ))/;

/**
 * Enter at the end of a list item starts the next one; Enter on an empty item ends the list.
 * Null when the caret is not at the end of a list line, so the textarea keeps its own Enter.
 */
export function continueList(edit: Edit): Edit | null {
  const { text, start, end } = edit;
  if (start !== end) return null;
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = text.indexOf("\n", start) === -1 ? text.length : text.indexOf("\n", start);
  if (lineEnd !== start) return null;
  const line = text.slice(from, start);
  const match = LIST_ITEM.exec(line);
  if (match === null) return null;
  const marker = match[0];
  if (line.length === marker.length) {
    // An empty item: remove the marker instead of adding another.
    return { text: text.slice(0, from) + text.slice(start), start: from, end: from };
  }
  const indent = match[1] ?? "";
  const number = match[2];
  const next =
    number !== undefined
      ? `${indent}${Number(number) + 1}. `
      : `${indent}${match[3] ?? match[5] ?? ""}${match[4] === undefined ? "" : "[ ] "}`;
  const insert = `\n${next}`;
  const at = start + insert.length;
  return { text: text.slice(0, start) + insert + text.slice(start), start: at, end: at };
}
