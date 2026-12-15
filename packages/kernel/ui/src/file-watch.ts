import { kernelPushes } from "@pane-ade/protocol";
import { useEffect, useRef } from "react";
import { z } from "zod";
import { activeClient } from "./active.ts";
import type { UiClient } from "./client.ts";
import { useFileWorkspaceId } from "./file-workspace.ts";
import type { Pane } from "./types.ts";

const anySnapshot = z.unknown();

// @unit ui.watch-file Watch the files of a workspace for changes made on disk, outside this pane
// Tells the server which file the pane shows and in which workspace (its host is
// where the file is), calls `onChange` when the file
// changes, and tells the server again after a reconnect (the server may have
// restarted and lost the watch, and changes may have been missed), calling
// `onChange` once so the pane catches up. Returns the stop function.
/** @public Exercised by the tests; `useFileWatch` is the entry the panes use. */
export function watchFile(
  client: Pick<UiClient, "push" | "trpc">,
  paneId: string,
  workspaceId: string,
  path: string | readonly string[],
  onChange: () => void,
): () => void {
  const files = typeof path === "string" ? [path] : [...path];
  const publish = (paths: string[]): void =>
    // @call workspace.watch-files The server watches the file's folder
    client.trpc.send(
      "file.watch",
      { paneId, workspaceId, paths },
      { severity: "warning", key: "file.watch" },
    );
  publish(files);
  const offChanged = client.push.on("file.changed", kernelPushes["file.changed"], (event) => {
    if (
      event.workspaceId === workspaceId &&
      event.paths.some((changed) => files.includes(changed))
    ) {
      onChange();
    }
  });
  const offSnapshot = client.push.on("state.snapshot", anySnapshot, () => {
    publish(files);
    onChange();
  });
  return () => {
    offChanged();
    offSnapshot();
    publish([]);
  };
}

// @unit ui.use-file-watch Re-run a callback whenever the pane's file changes on disk
// `onChange` may change on every render without re-subscribing. Every pane
// that shows a file calls this, so none of them owns a watcher.
export function useFileWatch(
  pane: Pane,
  path: string | readonly string[] | null,
  onChange: () => void,
): void {
  const latest = useRef(onChange);
  latest.current = onChange;
  // @call ui.use-file-workspace-id Find the workspace whose host has the file
  const workspaceId = useFileWorkspaceId(pane);
  const paneId = pane.id;
  // A list is a new array on every render, so its contents are the identity: the effect
  // starts again only when they change, and reads the list itself from the latest render.
  const key = path === null ? null : JSON.stringify(path);
  const watched = useRef(path);
  watched.current = path;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the contents of `path`
  useEffect(() => {
    const files = watched.current;
    if (files === null || workspaceId === null) return undefined;
    // @call ui.watch-file Watch the file
    return watchFile(activeClient(), paneId, workspaceId, files, () => latest.current());
  }, [paneId, workspaceId, key]);
}
