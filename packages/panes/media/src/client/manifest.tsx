import { parsePaneConfig } from "@pane-ade/sdk";
import type { ClientContext, ClientManifest, Opener, PaneView } from "@pane-ade/sdk/client";
import { openPickedFile, type Pane } from "@pane-ade/ui";
import {
  IMAGE_MIME_BY_EXT,
  imagePaneDefinition,
  isImagePath,
  isVideoPath,
  mediaRefOf,
  VIDEO_MIME_BY_EXT,
  videoPaneDefinition,
} from "../shared/index.ts";
import { mediaManifest } from "../shared/manifest.ts";
import { ImagePane } from "./ImagePane.tsx";
import { imageHeader, videoHeader } from "./media-header.ts";
import { VideoPane } from "./VideoPane.tsx";
import { sourceName } from "./view.ts";

function mediaTitle(pane: Pane): string {
  const ref = mediaRefOf(parsePaneConfig(imagePaneDefinition, pane.config));
  return ref ? sourceName(ref) : pane.type;
}

// @unit media.pane-image Image pane #pane
const imageView: PaneView = {
  // @call media.open-image Open an image from the explorer, search or a link
  // @call media.path-form Type an image path into an empty pane
  // @call media.source Probe the file and load it for viewing
  // @call media.image-pane See the file name, size, type and zoom level
  // @call media.zoom-in Zoom in with the button
  // @call media.zoom-out Zoom out with the button
  // @call media.fit-to-stage Fit the image to the window
  // @call media.actual-size Show the image at 1:1
  // @call media.toggle-fit Double-click to toggle fit and 1:1
  // @call media.zoom-wheel Zoom with the mouse wheel
  // @call media.drag-start Press and drag to pan
  // @call media.drag-pan Pan while dragging
  // @call media.drag-end Release to stop panning
  // @call media.pinch-track Two fingers pinch to zoom and pan
  // @call media.zoom-keys Zoom and reset with 0, 1, + and -
  // @call media.measure-image Measure the image once it loads
  // @call media.reload-source Reload the image
  // @call media.edit-source Open an SVG's source in the editor
  // @call media.image-header Show the zoom, reload and SVG source buttons in the pane header
  // @call media.pane-image-commands Commands
  icon: "image",
  title: mediaTitle,
  View: ({ pane }) => <ImagePane pane={pane} />,
};

// @unit media.pane-video Video pane #pane
const videoView: PaneView = {
  // @call media.open-video Open a video from the explorer, search or a link
  // @call media.path-form Type a video path into an empty pane
  // @call media.source Probe the file and load it for playback
  // @call media.video-pane Play, pause and seek with the native controls
  // @call media.read-video-metadata See the size and duration once it loads
  // @call media.explain-video-error Read why playback failed
  // @call media.reload-source Reload the video
  // @call media.video-header Show the reload button in the pane header
  // @call media.pane-video-commands Commands
  icon: "film",
  title: mediaTitle,
  View: ({ pane }) => <VideoPane pane={pane} />,
};

// @unit media.open-media Claim a media path for a viewer pane
// A viewer of the same kind that shows the path is revealed; any other viewer of
// that kind may be retargeted.
function mediaOpener(
  definition: typeof imagePaneDefinition | typeof videoPaneDefinition,
  claims: (path: string) => boolean,
): Opener {
  return {
    kinds: ["file"],
    match: (target) => target.kind === "file" && claims(target.path),
    open(target) {
      if (target.kind !== "file") throw new Error("the viewers open files");
      return {
        type: definition.type,
        config: { path: target.path },
        isSame: (pane) => parsePaneConfig(definition, pane.config).path === target.path,
      };
    },
  };
}

// @unit media.open-image Claim image paths for the image pane
const imageOpener = mediaOpener(imagePaneDefinition, isImagePath);

// @unit media.open-video Claim video paths for the video pane
const videoOpener = mediaOpener(videoPaneDefinition, isVideoPath);

// @unit media.cmd-new-image pane.newImage — New image pane
const newImageCommand = () =>
  // @call ui.pick-file Pick an image file
  void openPickedFile("image", Object.keys(IMAGE_MIME_BY_EXT));

// @unit media.cmd-new-video pane.newVideo — New video pane
const newVideoCommand = () =>
  // @call ui.pick-file Pick a video file
  void openPickedFile("video", Object.keys(VIDEO_MIME_BY_EXT));

// @unit media.pane-image-commands Commands
const imageCommands = {
  // @call media.cmd-new-image New image pane
  "pane.newImage": newImageCommand,
};

// @unit media.pane-video-commands Commands
const videoCommands = {
  // @call media.cmd-new-video New video pane
  "pane.newVideo": newVideoCommand,
};

// @unit media.client Contribute the image and video pane UI
// Owns the viewers, image zoom/pan view state, the media probe, and
// the file openers that claim image and video paths.
function defineMediaManifest(): ClientManifest {
  return {
    ...mediaManifest,
    // Offers the editor for the source of an SVG.
    requires: ["editor"],
    views: { image: imageView, video: videoView },
    paneHeader: { image: imageHeader, video: videoHeader },
    commandHandlers: { ...imageCommands, ...videoCommands },
    activate(ctx: ClientContext) {
      ctx.registerOpener(imageOpener);
      ctx.registerOpener(videoOpener);
    },
  };
}

export const mediaClientManifest = defineMediaManifest();
