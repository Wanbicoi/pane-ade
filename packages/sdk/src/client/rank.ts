/**
 * Score how well `text` matches `query`, higher is better and negative means no
 * match. Search providers use it so every result list ranks the same way.
 */
export function fuzzyScore(query: string, text: string): number {
  if (!query) return 0;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (q === t) return 10000;

  const direct = t.indexOf(q);
  if (direct >= 0) {
    let score = 1000 - direct * 2;
    if (t.startsWith(q)) score += 400;
    const before = direct === 0 ? "" : (t[direct - 1] ?? "");
    if (direct === 0 || "/._-@: ".includes(before)) score += 150;
    return Math.max(1, score - t.length);
  }

  let cursor = 0;
  let streak = 0;
  let score = 0;
  for (const char of q) {
    const found = t.indexOf(char, cursor);
    if (found < 0) return -1;
    streak = found === cursor ? streak + 1 : 0;
    score += streak * 8 - found * 0.5;
    cursor = found + 1;
  }
  return Math.max(1, score - t.length * 2);
}
