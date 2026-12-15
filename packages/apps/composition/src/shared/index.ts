export {
  BUILTIN_CATALOG,
  builtinPaneIds,
  type Catalog,
  createCatalog,
  type PaneSet,
} from "./catalog.ts";
// TODO: rename the `kernel` to builtin or vice versa for consistency. Having a seperate GLOSSARY
// file.
export * from "./kernel/commands.ts";
export * from "./kernel/keymap.ts";
export * from "./kernel/manifest.ts";
export * from "./kernel/panes.ts";
