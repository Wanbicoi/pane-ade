import type { Theme } from "@pane-ade/core";
import { type Catalog, createCatalog, type PaneSet } from "../shared/catalog.ts";
import {
  createServerPaneRegistry,
  type ServerPaneRegistry,
  type ServerPaneSet,
} from "./manifests.ts";

/*
 * @summary Everything one boot composes from the pane sets
 * @details Created at the composition root and passed down to config loading,
 * | service creation, the router and the client runtime, so no module holds a
 * | process-wide catalog or failure list.
 */
export interface Composition {
  readonly catalog: Catalog;
  readonly server: ServerPaneRegistry;
  /** The themes user panes ship, with absolute css paths. Config loading merges them by name. */
  readonly themes: readonly Theme[];
  /** The css files user panes style their own slots with, added to every theme. */
  readonly stylesheets: readonly string[];
}

interface CompositionInput {
  readonly shared?: PaneSet;
  readonly server?: ServerPaneSet;
  readonly themes?: readonly Theme[];
  readonly stylesheets?: readonly string[];
}

export function createComposition({
  shared = {},
  server = {},
  themes = [],
  stylesheets = [],
}: CompositionInput = {}): Composition {
  return {
    themes,
    stylesheets,
    catalog: createCatalog(shared),
    server: createServerPaneRegistry(server),
  };
}
