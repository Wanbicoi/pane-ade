import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";

/** One inbox entry as the server sends it: markdown body plus the ids of its tags. */
export interface Entry {
  readonly id: string;
  readonly body: string;
  /** ISO timestamps. */
  readonly createdAt: string;
  readonly updatedAt: string;
  /** When it was archived (done); null while it is still in the inbox. */
  readonly archivedAt: string | null;
  readonly tagIds: readonly string[];
}

export interface Tag {
  readonly id: string;
  readonly name: string;
}

/** One row of the tags report. */
export interface TagReportRow extends Tag {
  readonly entries: number;
  /** Created date of the newest entry carrying the tag; null for a tag no entry uses yet. */
  readonly lastUsedAt: string | null;
}

export interface TagReport {
  readonly totalEntries: number;
  readonly untaggedEntries: number;
  readonly tags: readonly TagReportRow[];
}

// Two pane types in one package: the list/editor and the read-only tags report.
export const manifest = {
  id: "inbox",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    inbox: emptyPaneDefinition("inbox", { singleton: true }),
    "inbox-tags": emptyPaneDefinition("inbox-tags", { singleton: true }),
  },
  commands: [
    {
      id: "pane.newInbox",
      title: "New inbox pane",
      group: "pane",
      keywords: ["inbox", "notes", "entries"],
      bar: { side: "right", order: 30, icon: "sticky-note" },
    },
    {
      id: "inbox.capture",
      title: "Inbox: capture an entry",
      group: "inbox",
      keywords: ["inbox", "note", "capture", "new entry"],
    },
    {
      id: "pane.newInboxTags",
      title: "New inbox tags report",
      group: "pane",
      keywords: ["inbox", "tags", "report"],
    },
  ],
} as const satisfies PaneManifest;
