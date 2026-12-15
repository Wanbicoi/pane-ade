import { Button, Icon, type KeymapConfig, useClientState } from "@pane-ade/ui";
import {
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useRef,
} from "react";
import { KeymapRows } from "./keymap-rows.tsx";
import { useKeymapEntries } from "./useKeymapEntries.ts";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// @unit client.keymap-help Show keymap help (headless)
export function KeymapHelp({ config }: { config: KeymapConfig | undefined }): ReactElement {
  const setShowKeymapHelp = useClientState((s) => s.setShowKeymapHelp);
  // @call client.use-keymap-entries List every binding, with its title, for the full list
  const entries = useKeymapEntries(config);
  const overlayRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    overlayRef.current?.focus();
    return () => previous?.focus();
  }, []);

  // @unit client.keymap-help-key-down Close the keymap help on Escape or Enter and trap Tab focus inside it
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape" || event.key === "Enter") {
      setShowKeymapHelp(false);
      return;
    }
    if (event.key !== "Tab") return;
    const dialog = overlayRef.current;
    if (!dialog) return;
    const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div data-pane-ade-slot="keymap-overlay">
      <div
        ref={overlayRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        data-pane-ade-slot="keymap-dialog"
      >
        <div data-pane-ade-slot="keymap-header">
          <Icon name="keyboard" />
          <span id={titleId} data-pane-ade-slot="keymap-title">
            keymap
          </span>
          <Button variant="ghost" size="xs" onClick={() => setShowKeymapHelp(false)}>
            close
          </Button>
        </div>
        {config && (
          <p data-pane-ade-slot="keymap-meta">
            leader: <code>{config.leader}</code> · timeout {config.timeoutMs}ms
          </p>
        )}
        <div data-pane-ade-slot="keymap-body">
          <KeymapRows entries={entries} />
        </div>
      </div>
    </div>
  );
}
