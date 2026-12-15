import {
  isAbsoluteWirePath,
  parsePaneConfig,
  relativeInside,
  resolveWirePath,
} from "@pane-ade/sdk";
import { linkOpenContext } from "@pane-ade/sdk/client";
import {
  clientState,
  fileWorkspaceId,
  reportError,
  shellWorkspaceId,
  workbench,
} from "@pane-ade/ui";
import { explorerPaneDefinition } from "../shared/index.ts";
import { useExplorerState } from "./state.ts";

function textArg(args: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = args?.[key];
  return typeof value === "string" ? value : undefined;
}

// Name a linked folder by its absolute path. An absolute path is taken as is and a
// relative one resolves from the folder of `sourcePath` (a file), else from the
// workspace folder. A `..` past the top stays at the top.
/** @public Exercised by the tests. */
export function resolveFolder(workspacePath: string, text: string, sourcePath?: string): string {
  const base =
    sourcePath !== undefined && isAbsoluteWirePath(sourcePath)
      ? resolveWirePath(sourcePath, "..")
      : workspacePath;
  return resolveWirePath(base, text);
}

// NOTE: A newly created pane has no tree until it mounts, so the reveal waits for it.
function whenTreeReady(paneId: string, run: () => void): void {
  if (useExplorerState.getState().panes[paneId]) {
    run();
    return;
  }
  const stop = useExplorerState.subscribe((state) => {
    if (!state.panes[paneId]) return;
    stop();
    run();
  });
}

// @unit explorer.open-folder Show a linked folder in an explorer
// `explorer.open` with no `cwd` only shows the workspace tree. With one, a link
// pattern names a folder, resolved against the clicked pane's file or the workspace
// and read on the workspace's host. The folder opens in an explorer pane that
// starts there (an open one for it is brought forward instead), inside the
// workspace or not. With `reveal: true` a folder inside the workspace is instead
// focused in the workspace's own tree.
export async function openExplorerFolder(args: Record<string, unknown> | undefined): Promise<void> {
  const cwd = textArg(args, "cwd");
  if (cwd === undefined) {
    // @call ui.open Reveal the tree, or create it (the explorer is a singleton)
    void workbench.open({ target: { kind: "pane", type: "explorer" } });
    return;
  }
  const state = clientState();
  const workspaceId = textArg(args, "workspaceId") ?? shellWorkspaceId(state) ?? undefined;
  const workspace = state.workspaces.find((candidate) => candidate.id === workspaceId);
  if (!workspace || cwd.startsWith("~")) {
    reportError(new Error(`cannot open this folder: ${cwd}`), {
      severity: "warning",
      source: "explorer.open",
    });
    return;
  }
  const folder = resolveFolder(workspace.path, cwd, textArg(args, "sourcePath"));
  const inside = relativeInside(workspace.path, folder);
  if (args?.reveal === true && inside !== undefined) {
    // @call explorer.reveal-folder Focus the folder in the workspace's own tree
    await revealInWorkspaceTree(workspace.id, inside);
    return;
  }
  // @call explorer.open-rooted Open or bring forward an explorer rooted at the folder
  await openRootedExplorer(workspace.id, folder, args);
}

// @unit explorer.reveal-folder Focus a folder inside the workspace in the workspace's own tree
async function revealInWorkspaceTree(workspaceId: string, relative: string): Promise<void> {
  // @call ui.open Reveal the workspace's own tree
  const opened = await workbench.open({
    target: { kind: "pane", type: "explorer" },
    from: { workspaceId },
  });
  if (!opened.ok || opened.paneId === null || relative === "") return;
  const paneId = opened.paneId;
  // @call explorer.reveal-file Expand the folder's ancestors and focus its row
  whenTreeReady(paneId, () => useExplorerState.getState().reveal(paneId, relative));
}

// @unit explorer.open-rooted Bring forward the explorer rooted at a folder, else open one beside the clicked pane
async function openRootedExplorer(
  workspaceId: string,
  folder: string,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  const shown = clientState().panes.find(
    (pane) =>
      pane.type === "explorer" &&
      fileWorkspaceId(clientState(), pane) === workspaceId &&
      parsePaneConfig(explorerPaneDefinition, pane.config).root === folder,
  );
  if (shown) {
    // @call ui.focus-pane Bring the explorer already on this folder forward
    workbench.focusPane(shown.id);
    return;
  }
  // @call ui.open Open an explorer whose tree starts at the folder, beside the clicked pane
  await workbench.open({
    target: { kind: "pane", type: "explorer", config: { root: folder } },
    duplicate: true,
    ...linkOpenContext(args),
  });
}
