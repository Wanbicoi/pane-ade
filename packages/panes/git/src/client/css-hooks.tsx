import type { CssHooksScenario } from "@pane-ade/sdk/client";
import type { ReactNode } from "react";
import { markEdits, pickRanges, tokenize } from "react-diff-view";
import type { FileDiff, GitChange } from "../shared/index.ts";
import { DiffPaneView } from "./DiffPane.tsx";
import { PatchTable } from "./PatchTable.tsx";
import { patchFile } from "./patch-hunks.ts";
import { ReviewSectionView } from "./ReviewSectionView.tsx";
import { type ReviewList, ReviewView } from "./ReviewView.tsx";
import type { DiffStatus } from "./useFileDiff.ts";
import type { PatchStatus } from "./usePatch.ts";

const view = (status: DiffStatus) => <DiffPaneView status={status} />;

const ready = (diff: FileDiff): DiffStatus => ({ kind: "ready", diff });

const review = (list: ReviewList, body: ReactNode) => <ReviewView list={list} body={body} />;

/** A file with two changes far apart, so a gap of hidden lines sits between them. */
const SAMPLE_PATCH = [
  "diff --git a/src/changed.ts b/src/changed.ts",
  "--- a/src/changed.ts",
  "+++ b/src/changed.ts",
  "@@ -1,4 +1,4 @@",
  " const one = 1;",
  "-const two = 2;",
  "+const two = 22;",
  " const three = 3;",
  " const four = 4;",
  "@@ -40,3 +40,4 @@",
  " export function last() {",
  "+  // added",
  "   return one;",
  " }",
  "",
].join("\n");

/** The colours of a real patch arrive once the file's grammar has loaded, so the sample brings its own. */
const patchView = () => {
  const file = patchFile(SAMPLE_PATCH);
  const coloured = [
    { type: "syntax", lineNumber: 1, start: 0, length: 5, properties: { token: "keyword" } },
    { type: "syntax", lineNumber: 41, start: 2, length: 8, properties: { token: "comment" } },
  ];
  const tokens = tokenize(file.hunks, {
    enhancers: [pickRanges([], coloured), markEdits(file.hunks, { type: "line" })],
  });
  return (
    <PatchTable
      type={file.type}
      hunks={file.hunks}
      tokens={tokens}
      layout="unified"
      wrap={false}
      onExpand={() => {}}
      failure={null}
    />
  );
};

const section = (
  change: GitChange,
  options: {
    selected?: boolean;
    collapsed?: boolean;
    status?: PatchStatus;
    largeLines?: number;
    patch?: ReactNode;
  } = {},
) => (
  <ReviewSectionView
    change={change}
    selected={options.selected ?? false}
    collapsed={options.collapsed ?? false}
    onToggleCollapsed={() => {}}
    status={options.status ?? { kind: "idle" }}
    largeLines={options.largeLines ?? null}
    onShowLarge={() => {}}
    patch={options.patch ?? null}
  />
);

const column = (
  <div data-pane-ade-slot="review-all">
    {section(
      { path: "src/changed.ts", status: "modified" },
      {
        selected: true,
        status: {
          kind: "ready",
          patch: { status: "ok", patch: SAMPLE_PATCH },
          file: patchFile(SAMPLE_PATCH),
        },
        patch: patchView(),
      },
    )}
    {section({ path: "src/gone.ts", status: "deleted" }, { collapsed: true })}
    {section({ path: "src/generated.json", status: "modified" }, { largeLines: 18000 })}
    {section({ path: "src/later.ts", status: "added" })}
  </div>
);

const changedFiles: ReviewList = {
  kind: "ready",
  truncated: false,
  changes: [
    { path: "src/changed.ts", status: "modified" },
    { path: "src/gone.ts", status: "deleted" },
    { path: "src/generated.json", status: "modified" },
    { path: "src/later.ts", status: "added" },
  ],
};

/** NOTE: `diff-host` is empty here: CodeMirror mounts into it in the browser. */
export const gitCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "diff",
    title: "No file",
    about: "A diff pane opened without a path has no body to show.",
    render: () => view({ kind: "idle" }),
  },
  {
    kind: "pane",
    name: "diff",
    title: "Loading",
    render: () => view({ kind: "loading" }),
  },
  {
    kind: "pane",
    name: "diff",
    title: "Modified file",
    about:
      "`diff-host` is the mount point of the unified merge view, which CodeMirror fills in the browser.",
    render: () => view(ready({ status: "ok", base: "a\n", current: "b\n" })),
  },
  {
    kind: "pane",
    name: "diff",
    title: "New file",
    render: () => view(ready({ status: "ok", base: null, current: "b\n" })),
  },
  {
    kind: "pane",
    name: "diff",
    title: "Deleted file",
    render: () => view(ready({ status: "ok", base: "a\n", current: null })),
  },
  {
    kind: "pane",
    name: "diff",
    title: "Binary file",
    render: () => view(ready({ status: "binary", base: null, current: null })),
  },
  {
    kind: "pane",
    name: "diff",
    title: "Too large",
    render: () => view(ready({ status: "too-large", base: null, current: null })),
  },
  {
    kind: "pane",
    name: "diff",
    title: "Failed to load",
    render: () => view({ kind: "error", message: "git: not a repository" }),
  },
  {
    kind: "pane",
    name: "review",
    title: "Every file of a range",
    about:
      "`review-all` scrolls one `review-section` per file. `review-section-header` sticks to the top while its diff scrolls; `aria-current` marks the file an explorer on the range opened last; `review-status` carries `data-status` (modified, added, deleted, untracked, conflict). A folded section shows its header only, and a diff of many hundreds of changed lines shows its size and a button instead. A file's changes are one `patch-diff`, a table of its changed hunks (react-diff-view's `diff`, `diff-gutter` and `diff-code` classes, with `-insert` and `-delete` for an added or removed line); `data-wrap` marks one that wraps long lines. `patch-expand` holds the button where lines between two hunks are hidden, and `patch-token` carries `data-token` (`comment`, `keyword`, `string`, `number`, `type`, `function`, `property`, `tag`, `punctuation`, `meta`) on each coloured run, once the file's grammar has loaded; `diff-code-edit` marks the words that changed inside a changed line.",
    render: () => review(changedFiles, column),
  },
  {
    kind: "pane",
    name: "review",
    title: "Loading",
    render: () => review({ kind: "loading" }, null),
  },
  {
    kind: "pane",
    name: "review",
    title: "No changes",
    render: () => review({ kind: "ready", changes: [], truncated: false }, null),
  },
  {
    kind: "pane",
    name: "review",
    title: "Failed to load",
    render: () => review({ kind: "error", message: "unknown revision: nope" }, null),
  },
];
