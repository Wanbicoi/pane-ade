import type { z } from "zod";

/**
 * How a stack or dock treats a pane type. Layout code reads these; it never
 * names a specific pane type.
 */
export interface PaneTraits {
  readonly headerless?: boolean;
  readonly fixedSize?: "fit";
  /** False when the pane cannot be closed. Defaults to true. */
  readonly closable?: boolean;
  /**
   * True when the pane works on a narrow screen (a phone, about 360px wide).
   * The mobile view shows a pane without it behind a best-on-desktop notice.
   */
  readonly narrow?: boolean;
}

export interface PaneDefinition<TType extends string = string, TConfig = unknown> {
  readonly type: TType;
  readonly defaultConfig: TConfig;
  readonly configSchema: z.ZodType<TConfig>;
  // TODO: Define a seperate FloatingPaneDefinition interface instead. Let have a rule for this to
  // avoid as much option field as possible
  /** The initial width and height, in CSS px, of the float this type opens in; default 560x360. The user may resize it. */
  readonly floatSize?: { readonly w: number; readonly h: number };
  /** True when opening the type creates a new float surface holding the pane, unless the request says otherwise. */
  readonly defaultFloating?: boolean;
  readonly singleton?: boolean;
  readonly traits?: PaneTraits;
  /**
   * What a duplicate (a tab or a split of the pane) starts with, given the source's config.
   * Without it the duplicate copies the config whole. A key that only seeds a pane's first
   * start (a session to continue) is dropped here, so a copy does not replay it.
   */
  duplicateConfig?(config: TConfig): TConfig;
}

export interface Pane<TType extends string = string, TConfig = unknown> {
  id: string;
  /**
   * The surface the pane's tab sits in; a workspace's own surface shares its id. A pane is
   * floating when `paneSurfaceKind` answers `float`; no flag says it.
   */
  surfaceId: string;
  type: TType;
  /** The name the user gave the pane; absent when it has none, so its live or type title shows. */
  title?: string;
  config: TConfig;
  sort: number;
  /**
   * The pane this one was opened from: the anchor of a tab, the source of a split, or the
   * pane an open request came from. Absent when it was opened from none. It may name a pane
   * that has since closed in a client's copy, so a reader looks it up and treats a miss as absent.
   */
  openedBy?: string;
  createdAt: number;
  updatedAt: number;
}
