interface DiffLine {
  op: "same" | "add" | "remove";
  text: string;
}

function linesOf(text: string): string[] {
  if (text === "") return [];
  return (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
}

const MAX_CELLS = 250_000;

// @unit acp.line-diff Compare two texts line by line: what stayed, what went and what came
// The agent sends whole before-and-after texts, not a patch. The longest run of lines both
// share stays as context, and the rest is removed or added. Two texts too large to compare
// exactly fall back to everything removed then everything added, which is still a true
// description of the change, only a noisier one.
export function lineDiff(before: string | null, after: string): DiffLine[] {
  const old = before === null ? [] : linesOf(before);
  const next = linesOf(after);
  if (old.length * next.length > MAX_CELLS) {
    return [
      ...old.map((text): DiffLine => ({ op: "remove", text })),
      ...next.map((text): DiffLine => ({ op: "add", text })),
    ];
  }
  // lengths[i][j] is the length of the longest shared run of old[i..] and next[j..].
  const lengths = Array.from({ length: old.length + 1 }, () =>
    new Array<number>(next.length + 1).fill(0),
  );
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = next.length - 1; j >= 0; j--) {
      const row = lengths[i];
      const below = lengths[i + 1];
      if (!row || !below) continue;
      row[j] =
        old[i] === next[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < old.length || j < next.length) {
    const here = old[i];
    const there = next[j];
    if (here !== undefined && there !== undefined && here === there) {
      out.push({ op: "same", text: here });
      i += 1;
      j += 1;
    } else if (
      here !== undefined &&
      (there === undefined || (lengths[i + 1]?.[j] ?? 0) >= (lengths[i]?.[j + 1] ?? 0))
    ) {
      out.push({ op: "remove", text: here });
      i += 1;
    } else if (there !== undefined) {
      out.push({ op: "add", text: there });
      j += 1;
    }
  }
  return out;
}

// @unit acp.change-counts Count the lines an edit added and removed
export function changeCounts(lines: readonly DiffLine[]): { added: number; removed: number } {
  return {
    added: lines.filter((line) => line.op === "add").length,
    removed: lines.filter((line) => line.op === "remove").length,
  };
}

type ShownLine = DiffLine | { op: "gap"; hidden: number };

export function foldUnchanged(lines: readonly DiffLine[], context = 2): ShownLine[] {
  const changed = lines.map((line) => line.op !== "same");
  const keep = [...changed];
  for (let at = 0; at < lines.length; at++) {
    // NOTE: Context spreads from a real change only, never from a line kept as context.
    if (!changed[at]) continue;
    for (let near = at - context; near <= at + context; near++) {
      if (near >= 0 && near < lines.length) keep[near] = true;
    }
  }
  const shown: ShownLine[] = [];
  let hidden = 0;
  lines.forEach((line, at) => {
    if (keep[at]) {
      if (hidden > 0) shown.push({ op: "gap", hidden });
      hidden = 0;
      shown.push(line);
    } else {
      hidden += 1;
    }
  });
  if (hidden > 0) shown.push({ op: "gap", hidden });
  return shown;
}
