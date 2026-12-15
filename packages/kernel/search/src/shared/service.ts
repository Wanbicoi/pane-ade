import type { FileHit, TextSearchResult } from "./rest.ts";
import type { SearchRules } from "./rules.ts";

/**
 * What search offers other panes: file and text queries over a workspace root.
 * `rules` says what the run skips; without it the defaults apply.
 */
export interface SearchService {
  /** `host` names the host the workspace runs on; the files are listed and read there. */
  search(
    host: string,
    root: string,
    query: string,
    limit: number,
    extensions?: readonly string[],
    rules?: SearchRules,
  ): Promise<FileHit[]>;
  searchText(
    host: string,
    root: string,
    query: string,
    limit: number,
    rules: SearchRules,
    /** Absolute files to search; empty searches the whole workspace. */
    paths: readonly string[],
    signal?: AbortSignal,
  ): Promise<TextSearchResult>;
  invalidate(host: string, root: string): void | Promise<void>;
}
