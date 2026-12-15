import type { ReactElement } from "react";

interface Props {
  /** The image's `src`: a data URL of the bytes the server read. */
  src: string;
  /** What the agent called the image, or its path. */
  label: string;
  onOpen: () => void;
}

// @unit acp.agent-image-button Show an agent's image as a button that opens it in its viewer
// The chat shows the image small. The button is the way in to a viewer that can zoom, so it
// has a name and a title and takes the keyboard like any control.
export function AgentImageButton({ src, label, onOpen }: Props): ReactElement {
  return (
    <button
      type="button"
      data-pane-ade-slot="acp-image-open"
      title="Open to zoom"
      aria-label={`Open ${label} to zoom`}
      onClick={onOpen}
    >
      <img data-pane-ade-slot="acp-message-image" src={src} alt={label} />
    </button>
  );
}
