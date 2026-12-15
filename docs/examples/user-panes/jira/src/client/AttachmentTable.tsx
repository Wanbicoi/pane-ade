import { ColumnResizeHandle, ListItemButton, ResizableTable } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { attachmentUrl } from "../shared/attachment-route.ts";
import type { Attachment } from "../shared/methods.ts";
import { useDetailPaneId } from "./detail-pane-id.ts";
import { isViewable, openMedia } from "./open-media.ts";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The part of a MIME type a reader recognises: `png`, `mp4`, `pdf`. */
function shortType(mimeType: string): string {
  return mimeType.split("/").pop()?.replace(/^x-/, "") ?? mimeType;
}

const COLUMNS = ["Name", "Type", "Size", "Added", "By"] as const;

/** The control a row's click reaches: the media viewer for an image or video, else a download. */
function OpenFile({ file }: { file: Attachment }): ReactElement {
  const paneId = useDetailPaneId();
  if (isViewable(file)) {
    return (
      <ListItemButton
        title={`Open ${file.filename} in the media viewer`}
        onClick={() => openMedia(file, paneId)}
      >
        {file.filename}
      </ListItemButton>
    );
  }
  return (
    <a href={attachmentUrl(file.id)} download={file.filename} title={`Download ${file.filename}`}>
      {file.filename}
    </a>
  );
}

export interface AttachmentTableProps {
  attachments: readonly Attachment[];
}

/**
 * An issue's files as a table whose columns resize. A click anywhere on a row opens an image or
 * video in the media viewer beside the detail and downloads any other file.
 */
export function AttachmentTable({ attachments }: AttachmentTableProps): ReactElement | null {
  if (attachments.length === 0) return null;
  return (
    <section data-pane-ade-slot="jira-attachments">
      <h3>Attachments ({attachments.length})</h3>
      <ResizableTable data-pane-ade-slot="jira-rows">
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column}>
                {column}
                <ColumnResizeHandle />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {attachments.map((file) => (
            <tr key={file.id}>
              <td data-pane-ade-slot="jira-row-open" title={file.filename}>
                <OpenFile file={file} />
              </td>
              <td>{shortType(file.mimeType)}</td>
              <td>{formatSize(file.size)}</td>
              <td
                title={file.created === null ? undefined : new Date(file.created).toLocaleString()}
              >
                {file.created === null ? "" : new Date(file.created).toLocaleDateString()}
              </td>
              <td>{file.author ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </ResizableTable>
    </section>
  );
}
