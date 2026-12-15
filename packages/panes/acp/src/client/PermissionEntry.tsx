import { Button } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { AcpEntry } from "../shared/index.ts";

type PermissionEntry = Extract<AcpEntry, { kind: "permission" }>;

interface Props {
  entry: PermissionEntry;
  onAnswer(optionId: string | null): void;
}

// @unit acp.permission-entry Ask the user to allow or refuse what the agent wants to do
// Nothing is answered for the user: the agent waits until a button is pressed or the
// turn is cancelled. Once answered, the buttons give way to the choice that was made.
export function PermissionEntry({ entry, onAnswer }: Props): ReactElement {
  const answered = entry.outcome !== undefined;
  const chosen = entry.options.find((option) => option.id === entry.outcome);
  return (
    <section
      data-pane-ade-slot="acp-permission"
      data-answered={answered}
      aria-label={`Permission: ${entry.title}`}
    >
      <div data-pane-ade-slot="acp-tool-title">{entry.title}</div>
      {answered ? (
        <div data-pane-ade-slot="acp-tool-body">{chosen?.name ?? "Cancelled"}</div>
      ) : (
        <div data-pane-ade-slot="acp-permission-options">
          {entry.options.map((option) => (
            <Button
              key={option.id}
              size="xs"
              variant={option.kind.startsWith("allow") ? "primary" : "outline"}
              onClick={() => onAnswer(option.id)}
            >
              {option.name}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
