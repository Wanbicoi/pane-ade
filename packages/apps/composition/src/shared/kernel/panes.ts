import {
  type BarConfig,
  barConfigSchema,
  DEFAULT_BAR,
  emptyPaneDefinition,
  type PaneDefinition,
} from "@pane-ade/core";

/*
 * NOTE: Pane types owned by the kernel rather than a pane package. They are
 * projections of kernel state, so they have no pane package of their own.
 */
export const KERNEL_PANES = {
  workspaces: emptyPaneDefinition("workspaces", {
    singleton: true,
    traits: { narrow: true },
  }),
  search: emptyPaneDefinition("search", {
    floatSize: { w: 680, h: 440 },
    defaultFloating: true,
    singleton: true,
    traits: { narrow: true },
  }),
  doctor: emptyPaneDefinition("doctor", {
    floatSize: { w: 720, h: 600 },
    defaultFloating: true,
    singleton: true,
    traits: { narrow: true },
  }),
  "mobile-preview": emptyPaneDefinition("mobile-preview", { singleton: true }),
  // The bar: headerless, fit-sized, locked, and alone on its dock side (the `fit` rule).
  bar: {
    type: "bar",
    defaultConfig: DEFAULT_BAR,
    configSchema: barConfigSchema,
    traits: { headerless: true, fixedSize: "fit", closable: false },
  } satisfies PaneDefinition<"bar", BarConfig>,
} as const;
