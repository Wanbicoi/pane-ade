import { Button, Icon } from "@pane-ade/ui";
import { type ReactElement, useState } from "react";

const STORAGE_KEY = "pane-ade.mobile-notice-dismissed.v1";

/** The pane types whose notice this device has dismissed. */
function dismissedTypes(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((type) => typeof type === "string") : [];
  } catch {
    // Unreadable storage or malformed JSON: nothing dismissed yet.
    return [];
  }
}

interface Props {
  /** The pane type the notice is about; dismissing it hides the notice for every pane of the type. */
  paneType: string;
}

// @unit client.mobile-notice Say that a pane type has not been tried at phone width, until the user dismisses it
// The dismissal is per device and per pane type, kept in local storage; storage that
// throws leaves the notice dismissed until reload.
export function MobileNotice({ paneType }: Props): ReactElement | null {
  const [hidden, setHidden] = useState(() => dismissedTypes().includes(paneType));
  if (hidden) return null;
  const dismiss = (): void => {
    setHidden(true);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...dismissedTypes(), paneType]));
    } catch {
      // Unavailable or full: the notice stays hidden until reload.
    }
  };
  return (
    <p data-pane-ade-slot="mobile-notice">
      <span>This pane has not been tried at phone width; it may be best on the desktop.</span>
      <Button
        variant="ghost"
        size="icon"
        title="Dismiss"
        aria-label="Dismiss the notice"
        onClick={dismiss}
      >
        <Icon name="x" />
      </Button>
    </p>
  );
}
