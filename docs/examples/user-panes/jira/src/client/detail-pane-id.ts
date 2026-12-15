import { createContext, useContext } from "react";

/**
 * The detail pane the controls inside it open things from: a related issue as a tab beside it, an
 * image or video in the media viewer beside it. DetailPane provides it once for its whole tree.
 */
export const DetailPaneIdContext = createContext<string | undefined>(undefined);

export function useDetailPaneId(): string {
  const paneId = useContext(DetailPaneIdContext);
  if (paneId === undefined) throw new Error("useDetailPaneId is used outside a Jira detail pane");
  return paneId;
}
