import { type BarEntry, isCommandEntry, isWidgetEntry } from "@pane-ade/core";
import type { ReactElement } from "react";
import { CommandButton } from "./CommandButton.tsx";
import { CommandMenu } from "./CommandMenu.tsx";
import { WidgetView } from "./WidgetView.tsx";

interface EntryViewProps {
  entry: BarEntry;
}

// @unit client.bar-entry-view Render one bar entry as a button, a menu or a widget
export function EntryView({ entry }: EntryViewProps): ReactElement {
  if (isCommandEntry(entry)) {
    // @call client.bar-command-button Render a command entry
    return (
      <CommandButton
        command={entry.command}
        args={entry.args}
        label={entry.label}
        icon={entry.icon}
      />
    );
  }
  if (isWidgetEntry(entry)) {
    // @call client.bar-widget Render a widget a pane contributes
    return <WidgetView widget={entry.widget} />;
  }
  // @call client.bar-command-menu Render a menu entry
  return <CommandMenu entry={entry} />;
}
