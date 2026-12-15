import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { AcpImage } from "../shared/index.ts";
import { imageSource } from "./image.ts";

interface Props {
  images: readonly AcpImage[];
  onRemove(index: number): void;
}

// @unit acp.image-chips Show the images waiting to be sent, each with a way to drop it
export function ImageChips({ images, onRemove }: Props): ReactElement {
  return (
    <ul data-pane-ade-slot="acp-composer-images" aria-label="Images to send">
      {images.map((image, index) => (
        // NOTE: The list only grows at the end and drops one at a time, so the position is the identity.
        // biome-ignore lint/suspicious/noArrayIndexKey: an image has no id of its own
        <li key={index} data-pane-ade-slot="acp-composer-image">
          <img src={imageSource(image)} alt={`Attachment ${index + 1}`} />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Remove image ${index + 1}`}
            onClick={() => onRemove(index)}
          >
            <Icon name="x" />
          </Button>
        </li>
      ))}
    </ul>
  );
}
