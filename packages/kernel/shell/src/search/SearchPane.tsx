import type { Pane } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { SearchPaneView } from "./SearchPaneView.tsx";
import { useSearchPane } from "./useSearchPane.ts";

interface SearchPaneProps {
  pane: Pane;
}

// @unit client.search-pane Search everything (headless)
export function SearchPane({ pane }: SearchPaneProps): ReactElement {
  // @call client.search-pane-model Own the query, requests and selection
  const model = useSearchPane(pane);
  // @call client.search-pane-view Render the search box, results and footer
  return <SearchPaneView model={model} />;
}
