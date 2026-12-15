/** @public The git contract: the service key and the value types other panes may name. */
export {
  type FileDiff,
  type FileDiffStatus,
  type FilePatch,
  fileDiffStatuses,
  GIT,
  type GitChange,
  type GitChangeStatus,
  type GitChanges,
  type GitService,
  gitChangeStatuses,
  type LineStats,
} from "./contract/index.ts";
export {
  type DiffLayout,
  type DiffPaneConfig,
  type DiffViewConfig,
  diffPaneDefinition,
  parseFileDiff,
  parseFilePatch,
  parseGitChanges,
} from "./diff.ts";
export { gitManifest } from "./manifest.ts";
export type {
  GitListChangesParams,
  GitReadDiffParams,
  GitReadPatchParams,
} from "./params.ts";
export { reviewPaneDefinition } from "./review.ts";
