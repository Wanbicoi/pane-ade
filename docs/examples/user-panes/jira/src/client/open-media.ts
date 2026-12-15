import { reportError, workbench } from "@pane-ade/ui";
import { attachmentUrl } from "../shared/attachment-route.ts";
import type { Attachment } from "../shared/methods.ts";

/** Whether the media viewer plays this attachment: an image or a video. */
export function isViewable(file: Attachment): boolean {
  return file.mimeType.startsWith("image/") || file.mimeType.startsWith("video/");
}

/**
 * Open an image or video attachment in the media viewer, as a tab beside the detail (the way the
 * agent chat opens an image). The viewer loads the pane's attachment URL, which redirects to Jira.
 */
export function openMedia(file: Attachment, fromPaneId: string): void {
  workbench
    .open({
      target: {
        kind: "pane",
        type: file.mimeType.startsWith("video/") ? "video" : "image",
        config: { url: attachmentUrl(file.id), name: file.filename },
      },
      from: { paneId: fromPaneId },
      placement: "tab",
      duplicate: true,
    })
    .catch((error: unknown) => reportError(error, { source: "jira.openMedia" }));
}
