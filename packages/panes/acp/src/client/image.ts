import {
  ACP_IMAGE_TYPES,
  ACP_MAX_IMAGE_BYTES,
  ACP_MAX_IMAGES,
  type AcpImage,
} from "../shared/index.ts";

interface PastedImages {
  images: AcpImage[];
  refused: string[];
}

function imageType(type: string): AcpImage["mimeType"] | undefined {
  return ACP_IMAGE_TYPES.find((known) => known === type);
}

function toBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("could not read the image"));
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}

export function imageSource(image: AcpImage): string {
  return `data:${image.mimeType};base64,${image.data}`;
}

// @unit acp.paste-image Turn the images on the clipboard into the images a prompt carries
// Only the types an agent is sent, each under the size cap, and no more than a prompt holds
// (counting what is already attached). A file that is refused is named, so the user knows why
// it did not attach.
export async function readPastedImages(
  files: readonly File[],
  already: number,
): Promise<PastedImages> {
  const images: AcpImage[] = [];
  const refused: string[] = [];
  for (const file of files) {
    const name = file.name === "" ? "the pasted image" : file.name;
    const mimeType = imageType(file.type);
    if (mimeType === undefined) {
      refused.push(`${name} is not a png, jpeg, gif or webp image`);
    } else if (file.size > ACP_MAX_IMAGE_BYTES) {
      refused.push(`${name} is larger than ${ACP_MAX_IMAGE_BYTES / 1024 / 1024} MB`);
    } else if (already + images.length >= ACP_MAX_IMAGES) {
      refused.push(`a prompt holds at most ${ACP_MAX_IMAGES} images`);
      break;
    } else {
      // NOTE: One at a time: the cap counts the images kept so far, in the order they were pasted.
      images.push({ mimeType, data: await toBase64(file) });
    }
  }
  return { images, refused };
}
