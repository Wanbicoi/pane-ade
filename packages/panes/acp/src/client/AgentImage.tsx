import { type ReactElement, useContext, useEffect, useState } from "react";
import type { AcpImage } from "../shared/index.ts";
import { AgentImageButton } from "./AgentImageButton.tsx";
import { readImage } from "./api.ts";
import { imageSource } from "./image.ts";
import { AgentLinkContext } from "./link-context.ts";
import { openAgentImage } from "./open-image.ts";

interface Props {
  /** The absolute path of the image file the agent named. */
  path: string;
  /** What the agent called it; shown while the image loads and when it cannot be shown. */
  alt: string;
}

type Loaded = { state: "loading" } | { state: "missing" } | { state: "ready"; image: AcpImage };

// @unit acp.agent-image Show an image file the agent named by path, inline where it wrote it
// The agent picks the path, so the server reads it: only a png, jpeg, gif or webp inside the
// agent's own directory, under the size cap, ever arrives. Anything else shows the agent's
// description as text, as an image in agent text did before.
export function AgentImage({ path, alt }: Props): ReactElement {
  const origin = useContext(AgentLinkContext);
  const paneId = origin?.paneId;
  const [loaded, setLoaded] = useState<Loaded>({
    state: paneId === undefined ? "missing" : "loading",
  });
  const label = alt === "" ? path : alt;

  useEffect(() => {
    if (paneId === undefined) return undefined;
    let current = true;
    setLoaded({ state: "loading" });
    // @call acp.read-image-client Read the file's bytes
    readImage(paneId, path).then(
      (image) => current && setLoaded({ state: "ready", image }),
      () => current && setLoaded({ state: "missing" }),
    );
    return () => {
      current = false;
    };
  }, [paneId, path]);

  if (loaded.state !== "ready" || origin === undefined) return <>{label}</>;
  const openViewer = (): void => {
    // @call acp.open-image Open the image file in its viewer
    openAgentImage(path, origin);
  };
  // @call acp.agent-image-button Show the image as a button
  return <AgentImageButton src={imageSource(loaded.image)} label={label} onOpen={openViewer} />;
}
