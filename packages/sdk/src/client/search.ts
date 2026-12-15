import type { CommandMeta, KeymapConfig, Pane, Surface, Workspace } from "@pane-ade/core";

export type ResultKind = string;

export interface SearchResult {
  key: string;
  kind: ResultKind;
  title: string;
  /** A theme icon name drawn before the title, so a choice list can show the glyph it stands for. */
  icon?: string;
  subtitle?: string;
  badge?: string;
  /** The key that runs this row's command, as the keymap help writes it; shown beside the row. */
  shortcut?: string;
  score: number;
  /**
   * Text the preview shows when the row is selected. `key` names what is shown, so rows
   * with one key share one load; `line` (1-based) centres and marks that line of the loaded text;
   * `path` names the file, and its extension picks the syntax colours (none: plain text).
   */
  preview?: {
    key: string;
    load: (signal: AbortSignal) => Promise<string>;
    line?: number;
    path?: string;
  };
  value?: unknown;
  /** Text Tab puts in the search box in place of the query, such as a folder path ending in `/`. */
  complete?: string;
  run: () => void;
  secondary?: () => void;
}

export interface SearchContext {
  readonly query: string;
  readonly workspaces: readonly Workspace[];
  readonly panes: readonly Pane[];
  /** Every surface by id: a pane's `surfaceId` names the one it sits on. */
  readonly surfaces: Readonly<Record<string, Surface>>;
  readonly commands: readonly CommandMeta[];
  /** The keymap in effect, or null before the config has loaded. */
  readonly keymap: KeymapConfig | null;
}

export interface SearchRequest {
  readonly query: string;
  readonly workspaceId: string | null;
  readonly limit: number;
  readonly options: Readonly<Record<string, unknown>> | undefined;
  /** The user asked to search hidden files too; providers that read files should honor it. */
  readonly showHidden: boolean;
  /** Absolute files to search in; a provider that reads file contents limits itself to them. Left out, it searches everywhere. */
  readonly within?: readonly string[];
  /** Aborted when the query changes, so a stale answer never lands. */
  readonly signal: AbortSignal;
}

export interface SearchProvider {
  readonly kind: ResultKind;
  /** A query prefix (`@`, `>`) that limits the search to this provider; Tab cycles them. */
  readonly prefix?: string;
  readonly mixed?: boolean;
  readonly debounce?: number;
  /** NOTE: Rows from state the client already holds. The context is shared, so read it and never edit it. */
  search?(context: Readonly<SearchContext>): Omit<SearchResult, "kind">[];
  readonly fetchEmpty?: boolean;
  /** Rows that need a request, such as a server query. It runs only for a non-empty query unless `fetchEmpty`. */
  fetch?(
    request: SearchRequest,
  ): Promise<{ results: Omit<SearchResult, "kind">[]; partial?: boolean }>;
}

export interface PickRequest {
  readonly kind: ResultKind;
  readonly options?: Readonly<Record<string, unknown>>;
}

/**
 * One run of choices the picker shows without closing between them: a pane asks for a
 * host, then a folder on it. The picker stays open until `end`, or until the user gives up.
 */
export interface PickSession {
  /**
   * Show the choice and answer with the row the user chose, or null when they gave up.
   * A null from the user ends the session: later picks answer null at once.
   */
  pick(request: PickRequest): Promise<SearchResult | null>;
  end(): void;
}

/** Opens a session. The picker shows nothing until the first `pick` of the session. */
export type Picker = () => PickSession;
