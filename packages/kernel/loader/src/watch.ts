import { type FSWatcher, watch } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { errorMessage } from "@pane-ade/sdk";
import type { UserPane, UserPaneHost } from "./load.ts";
import { PANE_CONFIG_FILE, PANE_LOCAL_CONFIG_FILE } from "./pane-config.ts";
import { paneLog } from "./pane-log.ts";

const IGNORED = new Set(["node_modules", "data", ".git"]);
const DEBOUNCE_MS = 300;

type TimerHandle = ReturnType<typeof setTimeout>;

interface WatchDeps {
  watch(
    dir: string,
    options: { recursive: boolean },
    listener: (event: string, filename: string | null) => void,
  ): FSWatcher;
  setTimer(callback: () => void, ms: number): TimerHandle;
  clearTimer(handle: TimerHandle): void;
}

const REAL_DEPS: WatchDeps = {
  watch: (dir, options, listener) =>
    watch(dir, options, (event, filename) =>
      listener(event, typeof filename === "string" ? filename : null),
    ),
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (handle) => clearTimeout(handle),
};

function ignored(path: string): boolean {
  return path.split(sep).some((part) => IGNORED.has(part)) || path.endsWith(".log");
}

function logOutcome(id: string, problems: readonly string[], prefix: string, ok: string): void {
  if (problems.length === 0) {
    paneLog(id).info(ok);
    return;
  }
  for (const problem of problems) paneLog(id).error(`${prefix}: ${problem}`);
}

// @unit loader.reload-pane Rebuild a user pane's client and restart its server, then tell the browser
// The one reload both triggers share: the file watcher after an edit, and `userPane.reload` on
// demand. The outcome goes to the log, and the problems come back so a caller can show them.
// It does not apply a change to the shared manifest or package.json, which the kernel already
// imported.
export async function reloadUserPane(
  pane: UserPane,
  notify: (panePackageId: string) => void,
): Promise<readonly string[]> {
  const { id } = pane.descriptor;
  const problems = await pane.reload();
  logOutcome(id, problems, "reload", "reloaded");
  notify(id);
  return problems;
}

// @unit loader.watch-panes Reload a user pane when its code files change
// Edits rebuild the client bundle and restart the server process, then
// `notify` tells the browser to reload. An edit to the pane's own config files
// (shared or local) only pushes the new section to the running server. A theme css file the pane declares is
// left alone: the config service watches it and the shell swaps the stylesheet
// live, so a style edit keeps the page and the pane's process. The client must
// not import that file, or its bundle would go stale. Changes to the shared
// port or package.json cannot be applied live (the kernel already imported
// them), so they are reported as needing a restart. Problems go to
// the log, never up to the caller: a broken edit must not take down the app.
export function watchPanes(
  host: UserPaneHost,
  notify: (panePackageId: string) => void,
  deps: WatchDeps = REAL_DEPS,
): () => void {
  const watchers: FSWatcher[] = [];
  const timers = new Map<string, TimerHandle>();
  const restartNeeded = new Set<string>();

  function reloadConfig(pane: UserPane): void {
    logOutcome(pane.descriptor.id, pane.reloadConfig(), "config", "config reloaded");
  }

  for (const pane of host.panes()) {
    const { dir, shared } = pane.descriptor;
    const sharedDir = shared.slice(0, shared.lastIndexOf(sep));
    const themeFiles = new Set([
      ...pane.descriptor.themes.map((theme) => theme.css),
      ...(pane.descriptor.css === undefined ? [] : [pane.descriptor.css]),
    ]);
    try {
      const watcher = deps.watch(dir, { recursive: true }, (_event, filename) => {
        if (filename === null || ignored(filename)) return;
        const full = `${dir}${sep}${filename}`;
        if (themeFiles.has(resolve(full))) return;
        const config = relative(dir, full);
        if (config === PANE_CONFIG_FILE || config === PANE_LOCAL_CONFIG_FILE) {
          // A config file is a section, not code: push it without a restart or a browser reload.
          const pending = timers.get(`${pane.descriptor.id}:config`);
          if (pending) deps.clearTimer(pending);
          timers.set(
            `${pane.descriptor.id}:config`,
            deps.setTimer(() => {
              timers.delete(`${pane.descriptor.id}:config`);
              reloadConfig(pane);
            }, DEBOUNCE_MS),
          );
          return;
        }
        if (full.startsWith(sharedDir) || relative(dir, full) === "package.json") {
          if (!restartNeeded.has(pane.descriptor.id)) {
            restartNeeded.add(pane.descriptor.id);
            paneLog(pane.descriptor.id).warn(
              "the shared manifest or package.json changed: restart pane-ade to apply it (client and server edits reload live)",
            );
          }
        }
        const pending = timers.get(pane.descriptor.id);
        if (pending) deps.clearTimer(pending);
        timers.set(
          pane.descriptor.id,
          deps.setTimer(() => {
            timers.delete(pane.descriptor.id);
            // @call loader.reload-pane Reload the pane
            void reloadUserPane(pane, notify);
          }, DEBOUNCE_MS),
        );
      });
      watchers.push(watcher);
    } catch (error) {
      paneLog(pane.descriptor.id).warn(`not watching for changes: ${errorMessage(error)}`);
    }
  }

  return () => {
    for (const watcher of watchers) watcher.close();
    for (const timer of timers.values()) deps.clearTimer(timer);
    timers.clear();
  };
}
