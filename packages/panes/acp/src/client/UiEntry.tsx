import { type ActionEvent, BuiltinActionType, Renderer } from "@openuidev/react-lang";
import { type ReactElement, useContext, useState } from "react";
import type { AcpEntry } from "../shared/index.ts";
import { CardEntryId, CardLabels, labelKey } from "./card-labels.ts";
import { AgentLinkContext } from "./link-context.ts";
import { openAgentAddress } from "./open-address.ts";
import { uiLibrary } from "./ui-library.tsx";

type UiEntry = Extract<AcpEntry, { kind: "ui" }>;

interface Props {
  entry: UiEntry;
  /** Send the user's click to the agent as their next message; absent where nobody can answer. */
  onAction?: (message: string) => void;
}

/** One answer as a person writes it: a list joined with commas, a flag as yes or no. */
function shown(value: unknown): string {
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (Array.isArray(value)) return value.map(String).join(", ");
  return String(value);
}

// @unit acp.ui-action Turn a click on a card into the user's next message
// The message is the button's text; a form's answers follow it, one line each, under the
// field's label (its name when the label is unknown), so the agent reads them as the user would.
export function cardReply(
  event: ActionEvent,
  labels: ReadonlyMap<string, string>,
): string | undefined {
  if (event.humanFriendlyMessage === "") return undefined;
  const form = event.formName === undefined ? undefined : event.formState?.[event.formName];
  if (typeof form !== "object" || form === null) return event.humanFriendlyMessage;
  const lines = Object.entries(form).map(([name, field]) => {
    const value =
      typeof field === "object" && field !== null && "value" in field ? field.value : field;
    return `${labels.get(labelKey(event.formName, name)) ?? name}: ${shown(value)}`;
  });
  if (lines.length === 0) return event.humanFriendlyMessage;
  return `${event.humanFriendlyMessage}\n\n${lines.join("\n")}`;
}

// @unit acp.ui-card Draw the card the agent showed, from the parts of the catalog
// Only a finished call is drawn: until then its input may be cut short, and a call the
// server refused is retried by the agent, so it shows nothing. A part that throws while drawing
// is left out by the renderer, which reports it; the card says so in one line, until it draws.
export function UiEntry({ entry, onAction }: Props): ReactElement | null {
  const [broken, setBroken] = useState(false);
  const origin = useContext(AgentLinkContext);
  const [labels] = useState(() => new Map<string, string>());
  if (entry.status === "failed") return null;
  if (entry.status !== "completed") {
    return (
      <div data-pane-ade-slot="acp-ui-card" data-status="pending">
        <span data-pane-ade-slot="acp-question-hint">Drawing a card…</span>
      </div>
    );
  }
  return (
    <section data-pane-ade-slot="acp-ui-card" data-status="completed" aria-label="Card">
      {/* rules: RC-33 exception — the renderer wraps each part in its own error boundary, which keeps the last good render and resets on a new program (tested in ui-entry.test.tsx); panes cannot import the shell's boundary and RC-01 forbids a class here. Remove when a render error can escape the renderer. */}
      <CardEntryId.Provider value={entry.id}>
        <CardLabels.Provider value={labels}>
          <Renderer
            response={entry.code}
            library={uiLibrary}
            isStreaming={false}
            onAction={(event) => {
              if (event.type === BuiltinActionType.OpenUrl) {
                // The click is the gesture, so a card's open button needs no link modifier.
                const url = event.params.url;
                // @call acp.open-address Open the address as a link in a reply would
                if (typeof url === "string" && origin !== undefined) openAgentAddress(url, origin);
                return;
              }
              // @call acp.ui-action Send the click as the user's message
              const message = cardReply(event, labels);
              if (message !== undefined) onAction?.(message);
            }}
            onError={(errors) => setBroken(errors.some((error) => error.code === "render-error"))}
          />
        </CardLabels.Provider>
      </CardEntryId.Provider>
      {broken ? (
        <span data-pane-ade-slot="acp-question-hint">Part of this card could not be shown</span>
      ) : null}
    </section>
  );
}
