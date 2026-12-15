import { CONTRACT_VERSION, type PaneManifest } from "@pane-ade/sdk";
import { imagePaneDefinition, videoPaneDefinition } from "./pane.ts";

const imagePane = {
  ...imagePaneDefinition,
} as const;

const videoPane = {
  ...videoPaneDefinition,
} as const;

export const mediaManifest = {
  id: "media",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { image: imagePane, video: videoPane },
  commands: [
    {
      id: "pane.newImage",
      title: "New image pane",
      group: "pane",
      keywords: ["preview", "picture", "png", "jpg", "jpeg", "gif", "webp", "avif", "svg"],
      bar: { side: "right", menu: "new-pane", order: 16, label: "image", icon: "image" },
    },
    {
      id: "pane.newVideo",
      title: "New video pane",
      group: "pane",
      keywords: ["movie", "play", "mp4", "webm"],
      bar: { side: "right", menu: "new-pane", order: 18, label: "video", icon: "film" },
    },
  ],
} as const satisfies PaneManifest;
