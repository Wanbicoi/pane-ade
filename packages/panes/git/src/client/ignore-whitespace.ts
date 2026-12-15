import { Change, diff } from "@codemirror/merge";

/** The first code point a line token may take, and the last before the surrogate range. */
const FIRST_TOKEN = 0x100;
const LAST_TOKEN = 0xd7ff;

interface Line {
  /** Where the line starts in its text. */
  from: number;
  /** Where it ends, newline included. */
  to: number;
  /** The line with every whitespace character removed. */
  key: string;
}

function linesOf(text: string): Line[] {
  const lines: Line[] = [];
  let from = 0;
  while (from < text.length) {
    const newline = text.indexOf("\n", from);
    const to = newline === -1 ? text.length : newline + 1;
    lines.push({ from, to, key: text.slice(from, to).replace(/\s+/g, "") });
    from = to;
  }
  return lines;
}

// @unit git.ignore-whitespace-diff Diff two texts as if their whitespace were the same
// Lines are equal when they match with all whitespace removed (git's `-w`), so a reindented or
// re-wrapped-at-the-edges line is not a change. Each line becomes one character, the changed
// runs of lines come from the merge package's own diff, and inside a changed run the
// characters are diffed again, so a real edit still highlights only what changed.
// More distinct lines than characters to give them falls back to the plain diff.
export function diffIgnoringWhitespace(a: string, b: string): readonly Change[] {
  const linesA = linesOf(a);
  const linesB = linesOf(b);
  const tokens = new Map<string, string>();
  const tokenOf = (line: Line): string | undefined => {
    const known = tokens.get(line.key);
    if (known !== undefined) return known;
    const code = FIRST_TOKEN + tokens.size;
    if (code > LAST_TOKEN) return undefined;
    const token = String.fromCharCode(code);
    tokens.set(line.key, token);
    return token;
  };
  const tokensA = linesA.map(tokenOf);
  const tokensB = linesB.map(tokenOf);
  if (tokensA.includes(undefined) || tokensB.includes(undefined)) return diff(a, b);

  const changes: Change[] = [];
  for (const run of diff(tokensA.join(""), tokensB.join(""))) {
    // A run of line indexes, as the text between its first line's start and its last line's end.
    const fromA = linesA[run.fromA]?.from ?? a.length;
    const toA = run.toA > run.fromA ? (linesA[run.toA - 1]?.to ?? a.length) : fromA;
    const fromB = linesB[run.fromB]?.from ?? b.length;
    const toB = run.toB > run.fromB ? (linesB[run.toB - 1]?.to ?? b.length) : fromB;
    for (const inner of diff(a.slice(fromA, toA), b.slice(fromB, toB))) {
      changes.push(
        new Change(fromA + inner.fromA, fromA + inner.toA, fromB + inner.fromB, fromB + inner.toB),
      );
    }
  }
  return changes;
}
