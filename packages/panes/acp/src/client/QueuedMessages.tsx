import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";

interface Props {
  /** The messages waiting for the running turn to end, oldest first. */
  queued: ReadonlyArray<{ id: string; text: string }>;
  onUnqueue(queuedId: string): void;
  onSendNow(queuedId: string): void;
}

// @unit acp.queued-messages List the messages that wait for the agent's turn to end
// Each can be taken back, or sent now, which stops the turn the agent is on.
export function QueuedMessages({ queued, onUnqueue, onSendNow }: Props): ReactElement | null {
  if (queued.length === 0) return null;
  return (
    <ul data-pane-ade-slot="acp-queue" aria-label="Queued messages">
      {queued.map((item) => (
        <li key={item.id} data-pane-ade-slot="acp-queue-item">
          <span>{item.text}</span>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Send now: ${item.text}`}
            onClick={() => onSendNow(item.id)}
          >
            <Icon name="corner-down-right" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Remove from the queue: ${item.text}`}
            onClick={() => onUnqueue(item.id)}
          >
            <Icon name="x" />
          </Button>
        </li>
      ))}
    </ul>
  );
}
