import { parsePaneConfig } from "@pane-ade/sdk";
import {
  Card,
  CardBody,
  type Pane,
  useClientState,
  useFileWatch,
  useFileWorkspaceId,
  usePaneHandlers,
} from "@pane-ade/ui";
import type { ReactElement } from "react";
import { diffPaneDefinition } from "../shared/index.ts";
import { DiffBody } from "./DiffBody.tsx";
import { diffViewSettings } from "./diff-view-settings.ts";
import { type DiffStatus, useFileDiff } from "./useFileDiff.ts";
import { watchedPaths } from "./watched-paths.ts";

// @unit git.diff-pane Show one workspace file as a read-only diff against git or another file
// Loads the HEAD and working tree sides together (or, with `against`, the two
// files on disk), then renders them in one merge column or two, with the
// whitespace, wrap and layout the pane's config asks for.
export function DiffPane({ pane }: { pane: Pane }): ReactElement {
  const config = parsePaneConfig(diffPaneDefinition, pane.config);
  const path = config.path ?? null;
  const against = config.against ?? null;
  // @call ui.use-file-workspace-id Read the workspace a pane's files belong to
  const paneWorkspaceId = useFileWorkspaceId(pane);
  const workspaceId = config.workspaceId ?? paneWorkspaceId;
  // @call git.diff-view-settings Read the layout, wrap and whitespace choices
  const settings = diffViewSettings(pane.id, config);
  // @call git.use-file-diff Load and mount the file's diff
  const { status, hostRef, reload, goToChange } = useFileDiff({
    workspaceId,
    path,
    range: config.range ?? null,
    root: config.root ?? null,
    wrap: settings.wrap,
    against,
    layout: settings.layout,
    ignoreWhitespace: settings.ignoreWhitespace,
  });
  // A relative file starts at the checkout the pane names, else at its workspace folder.
  const workspaceFolder = useClientState(
    (state) => state.workspaces.find((one) => one.id === workspaceId)?.path ?? null,
  );
  // @call git.watched-paths Name the files whose change makes the diff stale
  const watched = watchedPaths(config.root ?? workspaceFolder, path, against);
  // @call ui.use-file-watch Read the diff again when either file changes on disk
  useFileWatch(pane, watched, reload);
  // The pane header's view buttons act on this diff.
  usePaneHandlers(pane.id, {
    reload,
    previousChange: () => goToChange("previous"),
    nextChange: () => goToChange("next"),
  });
  // @call git.diff-pane-view Render loading, error, binary, too-large, new-file and deleted-file states
  return <DiffPaneView status={status} hostRef={hostRef} />;
}

interface DiffPaneViewProps {
  status: DiffStatus;
  hostRef?: React.Ref<HTMLDivElement>;
}

// @unit git.diff-pane-view Render the diff pane for one diff state
// Presentational half of the diff pane, split out so every state can
// be rendered without the effects that load it.
export function DiffPaneView({ status, hostRef }: DiffPaneViewProps): ReactElement {
  return (
    <Card>
      <CardBody>
        {status.kind === "ready" && status.diff.status === "ok" && status.diff.base === null ? (
          <p data-pane-ade-slot="diff-note">new file</p>
        ) : null}
        {status.kind === "ready" && status.diff.status === "ok" && status.diff.current === null ? (
          <p data-pane-ade-slot="diff-note">deleted file</p>
        ) : null}
        <DiffBody status={status} hostRef={hostRef} />
      </CardBody>
    </Card>
  );
}
