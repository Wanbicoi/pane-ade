/** The box measures `Textarea` needs to fit one text box to its content. */
interface FitInput {
  /** The height the content needs, as `scrollHeight` reports it (padding in, border out). */
  readonly scrollHeight: number;
  /** Border thickness, top and bottom together (`offsetHeight - clientHeight`). */
  readonly border: number;
  /** Padding, top and bottom together. */
  readonly padding: number;
  /** The height of one line of text. */
  readonly lineHeight: number;
  readonly borderBox: boolean;
  /** The most lines the box shows before it scrolls; no ceiling when omitted. */
  readonly maxRows?: number;
}

/** The CSS `height` that fits the content, never above `maxRows` lines. */
export function fitHeight(box: FitInput): number {
  const needed = box.borderBox ? box.scrollHeight + box.border : box.scrollHeight - box.padding;
  if (box.maxRows === undefined) return needed;
  const cap = box.maxRows * box.lineHeight + (box.borderBox ? box.padding + box.border : 0);
  return Math.min(needed, cap);
}

/** One line of text in px; `line-height: normal` has no number, so it is the usual 1.2 of the font. */
export function lineHeightOf(style: Pick<CSSStyleDeclaration, "lineHeight" | "fontSize">): number {
  const own = Number.parseFloat(style.lineHeight);
  if (Number.isFinite(own)) return own;
  const font = Number.parseFloat(style.fontSize);
  return Number.isFinite(font) ? font * 1.2 : 0;
}
