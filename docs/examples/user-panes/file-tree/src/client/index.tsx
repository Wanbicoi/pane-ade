import type { ClientManifest, PaneView, PushParser } from "@pane-ade/sdk/client";
import {
  Checkbox,
  type Pane,
  paneClient,
  useClientState,
  useShellWorkspaceId,
  workbench,
} from "@pane-ade/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { manifest, type TreeEntry } from "../shared/index.ts";
import type { methods } from "../shared/methods.ts";

const PANE = "file-tree";

// Calls are typed by the schemas the pane declares in `shared/methods.ts` (a type-only import).
const api = paneClient<typeof methods>(PANE);

interface Changed {
  workspaceId: string;
  path: string;
}

// The server pushes `file-tree.changed`; rows that are open refetch.
const changeListeners = new Set<(changed: Changed) => void>();

// Annotated rather than `satisfies`: `onPush` infers its payload type from the declared parser, and
// the literal's own return type would widen `data` to `Changed | undefined`.
const changedParser: PushParser<Changed> = {
  safeParse(raw) {
    const value = raw as Partial<Changed> | null;
    return typeof value?.workspaceId === "string" && typeof value.path === "string"
      ? { success: true as const, data: value as Changed }
      : { success: false as const };
  },
};

function Branch({
  pane,
  entry,
  depth,
  showHidden,
}: {
  pane: Pane;
  entry: TreeEntry;
  depth: number;
  showHidden: boolean;
}) {
  const [open, setOpen] = useState(false);
  const relative = useRelative(pane, entry);
  const indent = { paddingLeft: depth * 12 };

  if (entry.kind === "file") {
    return (
      <button
        type="button"
        data-pane-ade-slot="file-tree-row"
        data-kind="file"
        style={indent}
        onClick={() =>
          void workbench.open({
            target: { kind: "file", path: entry.path },
            placement: "replace",
            focus: false,
          })
        }
      >
        {entry.name}
      </button>
    );
  }
  return (
    <div data-pane-ade-slot="file-tree-branch">
      <button
        type="button"
        data-pane-ade-slot="file-tree-row"
        data-kind="dir"
        data-open={open}
        style={indent}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "▾" : "▸"} {entry.name}
      </button>
      {open && <Listing pane={pane} path={relative} depth={depth + 1} showHidden={showHidden} />}
    </div>
  );
}

/** The workspace-relative path of an entry, given the pane's workspace root. */
function useRelative(pane: Pane, entry: TreeEntry): string {
  const workspaceId = useShellWorkspaceId();
  const root = useClientState((s) => s.workspaces.find((w) => w.id === workspaceId)?.path ?? "");
  return entry.path.startsWith(root) ? entry.path.slice(root.length).replace(/^[\\/]/, "") : "";
}

function Listing({
  pane,
  path,
  depth,
  showHidden,
}: {
  pane: Pane;
  path: string;
  depth: number;
  showHidden: boolean;
}) {
  const [entries, setEntries] = useState<TreeEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workspaceId = useShellWorkspaceId() ?? "";
  const alive = useRef(true);

  const load = useCallback(() => {
    api.call("list", { workspaceId, path, showHidden }).then(
      (next) => {
        if (!alive.current) return;
        setEntries(next);
        setError(null);
      },
      (cause: Error) => {
        if (alive.current) setError(cause.message);
      },
    );
  }, [workspaceId, path, showHidden]);

  useEffect(() => {
    alive.current = true;
    load();
    void api.call("watch", { paneId: pane.id, workspaceId, path }).catch(() => {});
    const onChange = (changed: Changed) => {
      if (changed.workspaceId === workspaceId && changed.path === path) load();
    };
    changeListeners.add(onChange);
    return () => {
      alive.current = false;
      changeListeners.delete(onChange);
      void api.call("unwatch", { paneId: pane.id, workspaceId, path }).catch(() => {});
    };
  }, [load, pane.id, workspaceId, path]);

  if (error) return <pre data-pane-ade-slot="file-tree-error">{error}</pre>;
  if (entries === null) return <p data-pane-ade-slot="file-tree-loading">…</p>;
  return (
    <div data-pane-ade-slot="file-tree-list">
      {entries.map((entry) => (
        <Branch key={entry.path} pane={pane} entry={entry} depth={depth} showHidden={showHidden} />
      ))}
    </div>
  );
}

function Tree({ pane }: { pane: Pane }) {
  const [showHidden, setShowHidden] = useState(false);
  return (
    <div data-pane-ade-slot="file-tree">
      {/* biome-ignore lint/a11y/noLabelWithoutControl: Checkbox renders the label's native input */}
      <label data-pane-ade-slot="file-tree-toggle">
        <Checkbox checked={showHidden} onCheckedChange={setShowHidden} /> hidden files
      </label>
      <Listing pane={pane} path="" depth={0} showHidden={showHidden} />
    </div>
  );
}

const view: PaneView = {
  icon: "folder-tree",
  title: () => "explorer",
  View: ({ pane }) => <Tree pane={pane} />,
};

const target = { kind: "pane", type: "explorer" } as const;

// The explorer is a singleton (see the shared manifest), so opening it again reveals it.
const openExplorer = () => void workbench.open({ target });
const newExplorer = () => void workbench.open({ target, duplicate: true });

const client: ClientManifest = {
  ...manifest,
  views: { explorer: view },
  commandHandlers: {
    "pane.newExplorer": newExplorer,
    "explorer.open": openExplorer,
  },
  activate(ctx) {
    ctx.onPush("file-tree.changed", changedParser, (changed) => {
      for (const listener of changeListeners) listener(changed);
    });
  },
};

export default client;
