import { parsePaneConfig } from "@pane-ade/sdk";
import type { PaneHeader, PaneHeaderAction } from "@pane-ade/sdk/client";
import { type Pane, runPaneHandler, workbench } from "@pane-ade/ui";
import { imagePaneDefinition, mediaRefOf, videoPaneDefinition } from "../shared/index.ts";

// @unit media.image-header The image pane's zoom, reload and SVG source buttons in its pane header
export function imageHeader(pane: Pane): PaneHeader | undefined {
  if (pane.type !== "image") return undefined;
  const ref = mediaRefOf(parsePaneConfig(imagePaneDefinition, pane.config));
  if (!ref) return undefined;
  const path = ref.kind === "file" ? ref.path : undefined;
  const actions: PaneHeaderAction[] = [
    {
      id: "zoom-out",
      label: "Zoom out",
      icon: "minus",
      // @call media.zoom-out Zoom out one step
      onSelect: () => runPaneHandler(pane.id, "zoomOut"),
    },
    {
      id: "zoom-in",
      label: "Zoom in",
      icon: "plus",
      // @call media.zoom-in Zoom in one step
      onSelect: () => runPaneHandler(pane.id, "zoomIn"),
    },
    {
      id: "fit",
      label: "Fit to window",
      icon: "scan",
      // @call media.fit-to-stage Fit the image to the window
      onSelect: () => runPaneHandler(pane.id, "fitToStage"),
    },
    {
      id: "actual-size",
      label: "Actual size",
      icon: "square",
      // @call media.actual-size Show the image at 1:1
      onSelect: () => runPaneHandler(pane.id, "actualSize"),
    },
    {
      id: "reload",
      label: "Reload image",
      icon: "refresh-cw",
      // @call media.reload-source Reload the image
      onSelect: () => runPaneHandler(pane.id, "reload"),
    },
  ];
  if (path !== undefined && /\.svg$/i.test(path)) {
    actions.push({
      id: "edit-source",
      label: "Open in editor",
      icon: "pencil",
      // @call media.edit-source Open an SVG's source in the editor
      onSelect: () => editSource(path),
    });
  }
  return { actions };
}

// @unit media.edit-source Open the shown SVG in the editor beside the image
function editSource(path: string): void {
  // @call ui.run-command Edit the file in the editor view
  void workbench.runCommand("editor.openFile", { path });
}

// @unit media.video-header The video pane's reload button in its pane header
export function videoHeader(pane: Pane): PaneHeader | undefined {
  if (pane.type !== "video") return undefined;
  const ref = mediaRefOf(parsePaneConfig(videoPaneDefinition, pane.config));
  if (!ref) return undefined;
  return {
    actions: [
      {
        id: "reload",
        label: "Reload video",
        icon: "refresh-cw",
        // @call media.reload-source Reload the video
        onSelect: () => runPaneHandler(pane.id, "reload"),
      },
    ],
  };
}
