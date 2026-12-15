import type { ReactElement } from "react";

/**
 * One state of a pane or bar entry that `docs/gen/css-hooks/` documents.
 *
 * A pane that renders `data-pane-ade-slot` elements lists the states worth
 * styling here (empty, populated, failed). `bun run fix` seeds each,
 * renders it to static markup and writes the slot tree into the docs, so the
 * docs show the markup the shell really emits.
 */
export interface CssHooksScenario {
  kind: "pane" | "entry";
  name: string;
  title: string;
  about?: string;
  /** Put the pane's client state in place; runs before every render. */
  seed?: () => void;
  render: () => ReactElement;
  /** Slots whose contents are documented elsewhere; printed as `…`. */
  fold?: readonly string[];
  from?: string;
}
