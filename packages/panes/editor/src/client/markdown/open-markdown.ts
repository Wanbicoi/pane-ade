import { parsePaneConfig } from "@pane-ade/sdk";
import type { Opener, OpenSpec, ResolvedOpenTarget } from "@pane-ade/sdk/client";
import { clientState, openPickedFile, workbench } from "@pane-ade/ui";
import { type MarkdownPaneConfig, markdownPaneDefinition } from "../../shared/index.ts";
import { isMarkdownPath, MARKDOWN_EXTENSIONS } from "./paths.ts";

function previewSpec(target: ResolvedOpenTarget): OpenSpec {
  if (target.kind !== "file") throw new Error("the preview shows files");
  return {
    type: "markdown",
    config: { path: target.path } satisfies MarkdownPaneConfig,
    isSame: (pane) => parsePaneConfig(markdownPaneDefinition, pane.config).path === target.path,
    canReplace: () => false,
  };
}

// @unit editor.markdown-opener Claim a file open that asks for its markdown preview
// A preview is never retargeted in place: opening the same path reveals the
// existing preview, any other path gets a new pane.
export const markdownOpener: Opener = {
  kinds: ["file"],
  view: "preview",
  open: previewSpec,
};

// @unit editor.markdown-default-opener Claim a plain open of a markdown file for the preview
// A request that names no view opens a markdown file in its preview, as an
// image opens in the image viewer; the `editor` view reaches the editor.
export const markdownDefaultOpener: Opener = {
  kinds: ["file"],
  match: (target) => target.kind === "file" && isMarkdownPath(target.path),
  open: previewSpec,
};

// @unit editor.open-markdown Open or focus a markdown pane for a path
// Reuses an existing preview of the same path; `new` always creates
// another pane. A missing path asks for a file to preview.
export function openMarkdown(path: string | null, mode: "reuse" | "new" = "reuse"): void {
  if (!path) {
    // @call ui.pick-file Pick a markdown file
    void openPickedFile("markdown", MARKDOWN_EXTENSIONS);
    return;
  }
  // @call ui.open Open the preview of the file
  void workbench.open({
    target: { kind: "file", path },
    view: { id: "preview" },
    duplicate: mode === "new",
  });
}

// @unit editor.markdown-preview-path Read the preview path from command args or the focused pane
export function previewPath(args?: Record<string, unknown>): string | null {
  const fromArgs = args?.path;
  if (typeof fromArgs === "string" && fromArgs.length > 0) return fromArgs;

  const state = clientState();
  const focused = state.panes.find((pane) => pane.id === state.focusedPaneId);
  const config = focused?.config;
  const path =
    typeof config === "object" && config !== null && "path" in config ? config.path : undefined;
  return typeof path === "string" && path.length > 0 ? path : null;
}
