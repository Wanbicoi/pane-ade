import type { CssHooksScenario } from "@pane-ade/sdk/client";
import type { Pane } from "@pane-ade/ui";
import { ImagePane } from "./ImagePane.tsx";
import type { SourceSnapshot } from "./source.ts";
import { VideoPane } from "./VideoPane.tsx";

const NOW = 1_700_000_000_000;

function pane(type: "image" | "video", path: string | null): Pane {
  return {
    id: "p1",
    surfaceId: "w1",
    type,
    config: path ? { path } : {},
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const ready = (mime: string, size: number): SourceSnapshot => ({
  status: "ready",
  error: null,
  size,
  mime,
  url: "/media/file",
});

const failed = (error: string): SourceSnapshot => ({
  status: "error",
  error,
  size: null,
  mime: null,
  url: null,
});

export const mediaCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "image",
    title: "No file",
    about: "Asks for a path; `media-stage` is `data-hidden`.",
    render: () => <ImagePane pane={pane("image", null)} />,
  },
  {
    kind: "pane",
    name: "image",
    title: "Loading",
    about: "While the file is probed.",
    render: () => <ImagePane pane={pane("image", "/work/shot.png")} />,
  },
  {
    kind: "pane",
    name: "image",
    title: "Loaded",
    about:
      "`media-checkerboard` sits behind the transparent parts of the image. " +
      '`media-frame` is `data-sized="true"` once the image has measured itself.',
    render: () => (
      <ImagePane
        pane={pane("image", "/work/shot.png")}
        preview={{ source: ready("image/png", 48_213), natural: { width: 800, height: 600 } }}
      />
    ),
  },
  {
    kind: "pane",
    name: "image",
    title: "Failed",
    about: "The file is missing or the browser cannot decode it.",
    render: () => (
      <ImagePane
        pane={pane("image", "/work/shot.png")}
        preview={{ source: failed("file not found") }}
      />
    ),
  },
  {
    kind: "pane",
    name: "video",
    title: "No file",
    render: () => <VideoPane pane={pane("video", null)} />,
  },
  {
    kind: "pane",
    name: "video",
    title: "Loading",
    render: () => <VideoPane pane={pane("video", "/work/demo.mp4")} />,
  },
  {
    kind: "pane",
    name: "video",
    title: "Loaded",
    about: '`media-stage` carries `data-video="true"`; the native controls are the element\'s own.',
    render: () => (
      <VideoPane
        pane={pane("video", "/work/demo.mp4")}
        preview={{
          source: ready("video/mp4", 5_242_880),
          meta: { width: 1280, height: 720, duration: 83 },
        }}
      />
    ),
  },
  {
    kind: "pane",
    name: "video",
    title: "Failed",
    render: () => (
      <VideoPane
        pane={pane("video", "/work/demo.mp4")}
        preview={{ source: failed("this browser cannot play this file") }}
      />
    ),
  },
];
