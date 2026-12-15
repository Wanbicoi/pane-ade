import { type FSWatcher, watch } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { defineServerPane, method } from "@pane-ade/sdk/server";
import type { TreeEntry } from "../shared/index.ts";
import { listParams, watchParams } from "../shared/methods.ts";

/** paneId -> "workspaceId:path" -> watcher */
const watchers = new Map<string, Map<string, FSWatcher>>();

function dropPane(paneId: string): void {
  for (const watcher of watchers.get(paneId)?.values() ?? []) watcher.close();
  watchers.delete(paneId);
}

export default defineServerPane({
  activate(ctx) {
    ctx.onPaneClose(dropPane);
  },

  dispose() {
    for (const paneId of [...watchers.keys()]) dropPane(paneId);
  },

  methods: {
    // List one directory. Directories first, then files, each sorted by name.
    list: method(listParams, async ({ workspaceId, path, showHidden }, ctx) => {
      const dir = await ctx.workspaces.resolve(workspaceId, path);
      const names = await readdir(dir, { withFileTypes: true });
      const entries: TreeEntry[] = names
        .filter((entry) => entry.name !== ".git" && (showHidden || !entry.name.startsWith(".")))
        .map((entry) => ({
          name: entry.name,
          path: join(dir, entry.name),
          kind: entry.isDirectory() ? ("dir" as const) : ("file" as const),
        }))
        .sort((a, b) =>
          a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1,
        );
      return entries;
    }),

    // Tell the client when an expanded directory changes on disk.
    watch: method(watchParams, async ({ paneId, workspaceId, path }, ctx) => {
      const key = `${workspaceId}:${path}`;
      const forPane = watchers.get(paneId) ?? new Map<string, FSWatcher>();
      watchers.set(paneId, forPane);
      if (forPane.has(key)) return true;
      const dir = await ctx.workspaces.resolve(workspaceId, path);
      let timer: ReturnType<typeof setTimeout> | null = null;
      const watcher = watch(dir, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => ctx.publish("file-tree.changed", { workspaceId, path }), 100);
      });
      watcher.on("error", () => watcher.close());
      forPane.set(key, watcher);
      return true;
    }),

    unwatch: method(watchParams, ({ paneId, workspaceId, path }) => {
      const key = `${workspaceId}:${path}`;
      watchers.get(paneId)?.get(key)?.close();
      watchers.get(paneId)?.delete(key);
      return true;
    }),
  },
});
