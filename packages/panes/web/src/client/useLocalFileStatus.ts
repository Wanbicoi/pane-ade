import { apiError } from "@pane-ade/ui";
import { useEffect, useState } from "react";
import { localFilePath } from "./open-link.ts";

type LocalFileStatus =
  | { status: "asking" }
  | { status: "served" }
  | { status: "refused"; message: string };

const ASKING: LocalFileStatus = { status: "asking" };
const SERVED: LocalFileStatus = { status: "served" };

// @unit web.local-file-status Ask the server whether it serves a local file, and why not
// A local file the server refuses would show as raw JSON in a frame, so the frame asks
// first. A URL that is not a local file is served. Only the answer matters, so a served
// file's body is cancelled; a network failure counts as served and the frame shows what
// it can.
export function useLocalFileStatus(url: string): LocalFileStatus {
  // @call web.local-file-path Learn whether the URL is a local file
  const isLocalFile = localFilePath(url) !== undefined;
  const [answer, setAnswer] = useState<LocalFileStatus>(ASKING);

  useEffect(() => {
    if (!isLocalFile) return;
    const controller = new AbortController();
    const settle = (next: LocalFileStatus): void => {
      if (!controller.signal.aborted) setAnswer(next);
    };
    // @call server.read-file Ask for the file and learn why it is refused
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (response.ok) {
          await response.body?.cancel();
          settle(SERVED);
          return;
        }
        const message = await apiError(
          response,
          `the server refused the file (${response.status})`,
        );
        settle({ status: "refused", message });
      })
      .catch(() => settle(SERVED));
    return () => controller.abort();
  }, [url, isLocalFile]);

  return isLocalFile ? answer : SERVED;
}
