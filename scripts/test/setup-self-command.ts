/*
 * Bun preload: tests that start a pane's child process start it as the program does,
 * `bun <cli entry> child ...`, so they say where that entry is.
 */
import { join } from "node:path";
import { setSelfCommand } from "../../packages/kernel/loader/src/self-command.ts";

setSelfCommand([
  process.execPath,
  join(import.meta.dir, "../../packages/apps/cli/bin/pane-ade.ts"),
]);
