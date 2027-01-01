import { type BarEntry, isCommandEntry, isWidgetEntry } from "@pane-ade/core";
import type { ReactElement } from "react";
import type { ResolvedBar } from "./defaultBar.ts";
import { EntryView } from "./EntryView.tsx";

const REGIONS = ["left", "center", "right"] as const;

interface Props {
  bar: ResolvedBar;
}

function entryKind(entry: BarEntry): string {
  if (isCommandEntry(entry)) return entry.command;
  if (isWidgetEntry(entry)) return entry.widget;
  return "menu";
}

// @unit client.bar-view Render the regions of a bar and their entries
// The dock's bar panes, the shell's fallback bar and the mobile view's bar draw
// the same entries in the same three regions, so a theme styles one set of
// entry slots; the caller gives the outer element.
export function BarView({ bar }: Props): ReactElement {
  return (
    <>
      {REGIONS.map((region) => (
        <div key={region} data-pane-ade-slot="topbar-region" data-region={region}>
          {bar[region].map((entry, index) => {
            const id = `${region}:${index}`;
            return (
              <div
                key={id}
                data-pane-ade-slot="bar-entry"
                data-entry={entryKind(entry)}
                data-id={id}
              >
                {/* @call client.bar-entry-view Render the entry */}
                <EntryView entry={entry} />
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
