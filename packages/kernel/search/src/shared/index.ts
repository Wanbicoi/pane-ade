/*
 * File and text search over a workspace root: the service key, its wire
 * contract and the value types. Kernel code, so nothing here is published to
 * panes; they reach search through the tRPC procedures and the search
 * provider registry.
 */
import { serviceKey } from "@pane-ade/sdk";
import type { SearchService } from "./service.ts";
import { SEARCH_CONTRACT } from "./wire.ts";

export const SEARCH = serviceKey<SearchService>("search", { contract: SEARCH_CONTRACT });
export { SEARCH_DEFAULT_CONFIG, searchConfigSchema } from "./config.ts";
export {
  type SearchFilesParams,
  type SearchTextParams,
  searchFilesParams,
  searchTextParams,
} from "./params.ts";
export {
  type FileHit,
  parseSearchFilesResponse,
  parseSearchTextResponse,
  searchFilesResponseSchema,
  searchTextResponseSchema,
  type TextHit,
  type TextSearchResult,
} from "./rest.ts";
export {
  DEFAULT_SEARCH_RULES,
  type SearchRules,
} from "./rules.ts";
export type { SearchService } from "./service.ts";
