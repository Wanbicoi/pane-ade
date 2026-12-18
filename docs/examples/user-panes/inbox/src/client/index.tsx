import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import { workbench } from "@pane-ade/ui";
import { manifest } from "../shared/index.ts";
import { InboxList } from "./InboxList.tsx";
import { TagsReport } from "./TagsReport.tsx";
import { capture, changeListeners } from "./use-inbox.ts";

const anyPayload = { safeParse: (data: unknown) => ({ success: true as const, data }) };

const inbox: PaneView = { icon: "sticky-note", title: () => "inbox", View: InboxList };
const tags: PaneView = { icon: "list", title: () => "inbox tags", View: TagsReport };

// Both panes are singletons, so opening again reveals them.
const open = (type: "inbox" | "inbox-tags") => () =>
  void workbench.open({ target: { kind: "pane", type } });

// Reveal the inbox, then hand the composer the focus (a composer that mounts later finds `pending`).
const captureEntry = () => {
  capture.pending = true;
  void workbench.open({ target: { kind: "pane", type: "inbox" } }).then(() => {
    for (const listener of capture.listeners) listener();
  });
};

const client: ClientManifest = {
  ...manifest,
  views: { inbox, "inbox-tags": tags },
  commandHandlers: {
    "pane.newInbox": open("inbox"),
    "pane.newInboxTags": open("inbox-tags"),
    "inbox.capture": captureEntry,
  },
  activate(ctx) {
    ctx.onPush("inbox.changed", anyPayload, () => {
      for (const listener of changeListeners) listener();
    });
  },
};

export default client;
