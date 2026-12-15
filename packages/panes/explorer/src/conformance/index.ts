import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConformanceSuite } from "@pane-ade/sdk/server";
import {
  EXPLORER_CONTRACT,
  type ExplorerChangedEvent,
  type ExplorerWatchService,
} from "../shared/contract/index.ts";

interface Fixture {
  root: string;
}

function nextEvent(
  service: ExplorerWatchService,
  predicate: (event: ExplorerChangedEvent) => boolean,
  what: string,
  timeoutMs = 2_000,
): Promise<ExplorerChangedEvent> {
  return new Promise((resolve, reject) => {
    let off = (): void => {};
    const timer = setTimeout(() => {
      off();
      reject(new Error(`timed out waiting for ${what}`));
    }, timeoutMs);
    off = service.onChange((event) => {
      if (!predicate(event)) return;
      clearTimeout(timer);
      off();
      resolve(event);
    });
  });
}

// @unit explorer.conformance-suite Behavioral checks every explorer watcher must pass
// Runs against the built-in in `bun test` and against a user
// replacement through `pane-ade check-contract explorer.watch`.
/** @public Checked by `pane-ade check-contract explorer.watch`. */
export const explorerConformance: ConformanceSuite<ExplorerWatchService, Fixture> = {
  contract: EXPLORER_CONTRACT,
  async fixture() {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-explorer-conformance-")));
    return { value: { root }, cleanup: async () => rmSync(root, { recursive: true, force: true }) };
  },
  checks: [
    {
      name: "a change in a watched directory is reported relative to the workspace root",
      async run(service, { root }) {
        const changed = nextEvent(
          service,
          (event) => event.workspaceId === "workspace-1",
          "the watched pane's change",
        );
        try {
          await service.setPane("pane-1", "workspace-1", "local", root, [""]);
          writeFileSync(join(root, "created.txt"), "x");
          const first = await changed;
          if (!first.paths.includes(""))
            throw new Error(`expected "" in ${JSON.stringify(first.paths)}`);
        } finally {
          await service.forgetPane("pane-1");
        }
      },
    },
    {
      name: "a forgotten pane no longer produces events",
      async run(service, { root }) {
        const events: ExplorerChangedEvent[] = [];
        const off = service.onChange((event) => events.push(event));
        try {
          await service.setPane("pane-2", "workspace-2", "local", root, [""]);
          await service.forgetPane("pane-2");
          await service.setPane("pane-3", "workspace-3", "local", root, [""]);
          // NOTE: The live pane's event proves the write was processed by the watcher.
          const live = nextEvent(
            service,
            (event) => event.workspaceId === "workspace-3",
            "the live pane's change",
          );
          writeFileSync(join(root, "ignored.txt"), "x");
          await live;
          if (events.some((event) => event.workspaceId === "workspace-2"))
            throw new Error("an event arrived after forgetPane");
        } finally {
          off();
          await service.forgetPane("pane-3");
        }
      },
    },
    {
      name: "an unsubscribed handler receives nothing",
      async run(service, { root }) {
        const events: ExplorerChangedEvent[] = [];
        const off = service.onChange((event) => events.push(event));
        off();
        await service.setPane("pane-3", "workspace-3", "local", root, [""]);
        const live = nextEvent(
          service,
          (event) => event.workspaceId === "workspace-3",
          "the subscribed handler's change",
        );
        writeFileSync(join(root, "late.txt"), "x");
        await live;
        await service.forgetPane("pane-3");
        if (events.length > 0) throw new Error("an unsubscribed handler was called");
      },
    },
  ],
};
