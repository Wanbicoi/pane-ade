import { MAX_RANGE_LENGTH } from "./contract/index.ts";

export interface DiffRange {
  base: string;
  head: string | null;
  mergeBase: boolean;
}

// NOTE: Whitespace and control characters never appear in a revision, and git
// reads a leading `-` as an option, so neither is accepted as a ref.
const BAD_REF = /[\s\p{Cc}]/u;

function validRef(ref: string): boolean {
  return ref !== "" && !ref.startsWith("-") && !BAD_REF.test(ref);
}

// @unit git.parse-range Parse a git revision range into its two sides
// Accepts git's own forms: `A`, `A..B` and `A...B`. An empty side of a
// two-dot range means HEAD, as in git. Returns null for a spec that is not a
// range, so callers refuse it instead of passing it on to git.
export function parseRange(spec: string): DiffRange | null {
  const text = spec.trim();
  if (text === "" || text.length > MAX_RANGE_LENGTH) return null;

  const dots = text.includes("...") ? "..." : text.includes("..") ? ".." : null;
  if (!dots) return validRef(text) ? { base: text, head: null, mergeBase: false } : null;

  const [left, right, ...extra] = text.split(dots);
  if (left === undefined || right === undefined || extra.length > 0) return null;
  const base = left === "" ? "HEAD" : left;
  const head = right === "" ? "HEAD" : right;
  if (!validRef(base) || !validRef(head)) return null;
  return { base, head, mergeBase: dots === "..." };
}
