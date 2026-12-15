import { type ReactElement, useContext } from "react";
import type { AcpImage } from "../shared/index.ts";
import { AgentImageButton } from "./AgentImageButton.tsx";
import { imageSource } from "./image.ts";
import { AgentLinkContext } from "./link-context.ts";
import { openAgentImage } from "./open-image.ts";

interface Props {
  image: AcpImage;
  label: string;
  /** The file the tool read, when it named one: the image opens in its viewer from here. */
  path?: string;
}

// @unit acp.tool-image Show an image block returned by a tool
// When the tool named the file it read, a click opens that file in the image viewer tab.
export function ToolImage({ image, label, path }: Props): ReactElement {
  const origin = useContext(AgentLinkContext);
  if (path === undefined || origin === undefined) {
    return (
      <img
        data-pane-ade-slot="acp-message-image"
        src={imageSource(image)}
        alt={label}
        loading="lazy"
        decoding="async"
      />
    );
  }
  // @call acp.agent-image-button Show the image as a button
  // @call acp.open-image Open the image file in its viewer
  return (
    <AgentImageButton
      src={imageSource(image)}
      label={label}
      onOpen={() => openAgentImage(path, origin)}
    />
  );
}
