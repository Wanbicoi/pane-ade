import type { ReactElement } from "react";
import { SearchPreviewView } from "./SearchPreviewView.tsx";
import { type PreviewTarget, usePreview } from "./usePreview.ts";

interface SearchPreviewProps {
  /** Absent when the selected result has nothing to show. */
  target: PreviewTarget | undefined;
}

// @unit client.search-preview Show the lines of the selected result's file around its match
export function SearchPreview({ target }: SearchPreviewProps): ReactElement {
  // @call client.search-use-preview Load the file
  const model = usePreview(target);
  // @call client.search-preview-view Render the lines
  return <SearchPreviewView model={model} />;
}
