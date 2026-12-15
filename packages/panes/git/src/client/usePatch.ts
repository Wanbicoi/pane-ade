import { errorMessage } from "@pane-ade/sdk";
import { useEffect, useRef, useState } from "react";
import type { FilePatch } from "../shared/index.ts";
import { readPatch } from "./api.ts";
import { type PatchFile, patchFile } from "./patch-hunks.ts";

export type PatchStatus =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | {
      kind: "ready";
      patch: FilePatch;
      /** The patch read into hunks; null unless its status is `ok`. */
      file: PatchFile | null;
    };

interface PatchOptions {
  workspaceId: string | null;
  /** The file to read; null reads nothing. */
  path: string | null;
  range: string | null;
  /** The checkout the path belongs to; null reads the workspace folder. */
  root: string | null;
  /** Treat lines that differ only in whitespace as unchanged. */
  ignoreWhitespace: boolean;
  /** A counter whose change reads the patch again, so one button can reload many files. */
  refresh: number;
}

/** The state a patch just read puts the section in; the one on screen stays when the patch is the same. */
function readyWith(patch: FilePatch): (current: PatchStatus) => PatchStatus {
  return (current) =>
    current.kind === "ready" &&
    current.patch.status === patch.status &&
    current.patch.patch === patch.patch
      ? current
      : { kind: "ready", patch, file: patch.status === "ok" ? patchFile(patch.patch) : null };
}

// @unit git.use-patch Load one file's patch once it is asked for
// A reload keeps the patch on screen and replaces it only when it really
// changed. A file that was already waiting when the reload came asks the server
// to resolve the range again; a file that appears later reuses what is fresh.
export function usePatch({
  workspaceId,
  path,
  range,
  root,
  ignoreWhitespace,
  refresh,
}: PatchOptions): PatchStatus {
  const [status, setStatus] = useState<PatchStatus>(() =>
    path && workspaceId ? { kind: "loading" } : { kind: "idle" },
  );
  const loadedKey = useRef<string | null>(null);
  const mountedAt = useRef(refresh);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `refresh` reads the same patch again
  useEffect(() => {
    if (!path || !workspaceId) {
      loadedKey.current = null;
      setStatus({ kind: "idle" });
      return undefined;
    }
    let cancelled = false;
    // Only a different patch shows the loading state; a reload of the same one keeps what is drawn.
    const key = JSON.stringify([path, workspaceId, range, root, ignoreWhitespace]);
    if (loadedKey.current !== key) setStatus({ kind: "loading" });
    loadedKey.current = key;
    // @call git.read-patch Load the file's changes
    readPatch(workspaceId, path, {
      ...(range ? { range } : {}),
      ...(root ? { root } : {}),
      ignoreWhitespace,
      fresh: refresh !== mountedAt.current,
    })
      .then((patch) => {
        if (!cancelled) setStatus(readyWith(patch));
      })
      .catch((reason: unknown) => {
        if (!cancelled) setStatus({ kind: "error", message: errorMessage(reason) });
      });
    return () => {
      cancelled = true;
    };
  }, [path, workspaceId, range, root, ignoreWhitespace, refresh]);

  return status;
}
