/**
 * Put `id` before `beforeId` in `ids`, or last when `beforeId` is null. The one rule every
 * manual move uses, for cards and for columns, on the server and in the keyboard handlers.
 * An unknown `beforeId` throws, and moving an id before itself changes nothing.
 */
export function moveBefore(
  ids: readonly string[],
  id: string,
  beforeId: string | null,
): readonly string[] {
  if (!ids.includes(id)) throw new Error(`No item ${id}`);
  if (beforeId === id) return ids;
  const rest = ids.filter((item) => item !== id);
  const at = beforeId === null ? rest.length : rest.indexOf(beforeId);
  if (at < 0) throw new Error(`No item ${beforeId}`);
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * The `beforeId` that moves `id` one place up (-1) or down (1) in `ids`: null means last.
 * `undefined` means there is nowhere to go (the first item up, the last item down, an
 * unknown id), so the caller makes no move.
 */
export function shiftTarget(
  ids: readonly string[],
  id: string,
  by: -1 | 1,
): string | null | undefined {
  const at = ids.indexOf(id);
  if (at < 0) return undefined;
  if (by < 0) return at > 0 ? (ids[at - 1] ?? undefined) : undefined;
  return at < ids.length - 1 ? (ids[at + 2] ?? null) : undefined;
}
