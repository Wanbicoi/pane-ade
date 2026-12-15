import type { WorkspaceLookup } from "@pane-ade/sdk";
import type { ServerManifest } from "@pane-ade/sdk/server";
import { mediaManifest } from "../shared/manifest.ts";
import { createMediaRoutes } from "./routes.ts";

interface MediaServerDeps {
  workspaces: Pick<WorkspaceLookup, "hostPath" | "locate">;
}

// @unit media.server Contribute the media server surface
export const mediaServerManifest: ServerManifest<MediaServerDeps> = {
  ...mediaManifest,
  // @call media.media-route Contribute media content routes
  routes: (deps) => createMediaRoutes(deps.workspaces),
};
