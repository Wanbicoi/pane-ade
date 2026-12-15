/** The narrowest a dragged table column gets, in pixels. */
const MIN_COLUMN_WIDTH = 48;

/** Pixels one arrow key press moves a column edge; a held shift moves the large step. */
export const KEY_STEP = 16;
export const KEY_STEP_LARGE = 64;

/** Set one column's width, clamped to the minimum, and keep every other column as it is. */
export function resizeColumn(
  widths: readonly number[],
  index: number,
  width: number,
): readonly number[] {
  if (index < 0 || index >= widths.length) return widths;
  const next = Math.max(MIN_COLUMN_WIDTH, Math.round(width));
  return widths.map((current, i) => (i === index ? next : current));
}

/** The width of the whole table, which fixed layout needs to honour its columns. */
export function totalWidth(widths: readonly number[]): number {
  return widths.reduce((sum, width) => sum + width, 0);
}
