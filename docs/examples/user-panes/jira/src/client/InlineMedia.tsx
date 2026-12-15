import type { MouseEvent, ReactElement, ReactNode } from "react";
import { attachmentUrl } from "../shared/attachment-route.ts";
import type { Attachment } from "../shared/methods.ts";
import { useDetailPaneId } from "./detail-pane-id.ts";
import { openMedia } from "./open-media.ts";

interface ViewerLinkProps {
  file: Attachment;
  children: ReactNode;
}

/** A link to the file whose plain click opens the media viewer; a modified click is the browser's. */
function ViewerLink({ file, children }: ViewerLinkProps): ReactElement {
  const paneId = useDetailPaneId();
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    openMedia(file, paneId);
  };
  return (
    <a
      data-pane-ade-slot="jira-media-link"
      href={attachmentUrl(file.id)}
      title={`Open ${file.filename} in the media viewer`}
      onClick={open}
    >
      {children}
    </a>
  );
}

export interface InlineMediaProps {
  file: Attachment;
}

/**
 * An image or video attachment in the description. An image opens in the media viewer on click; a
 * video plays here with its own controls, and its caption opens it in the viewer.
 */
export function InlineMedia({ file }: InlineMediaProps): ReactElement {
  const src = attachmentUrl(file.id);
  if (file.mimeType.startsWith("video/")) {
    return (
      <figure data-pane-ade-slot="jira-attachment">
        {/* biome-ignore lint/a11y/useMediaCaption: Jira attachments carry no caption tracks */}
        <video src={src} controls playsInline preload="metadata" />
        <figcaption>
          <ViewerLink file={file}>{file.filename}</ViewerLink>
        </figcaption>
      </figure>
    );
  }
  return (
    <figure data-pane-ade-slot="jira-attachment">
      <ViewerLink file={file}>
        <img src={src} alt={file.filename} />
      </ViewerLink>
      <figcaption>{file.filename}</figcaption>
    </figure>
  );
}
