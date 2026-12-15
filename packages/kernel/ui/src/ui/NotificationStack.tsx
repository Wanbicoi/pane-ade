import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  dismiss,
  type Notification,
  type NotificationAction,
  reportError,
  useNotifications,
} from "../notifications.ts";
import { Button } from "./button.tsx";
import { Icon } from "./icon.tsx";

const ERROR_ICON = "circle-alert";
const INFO_ICON = "info";

type PauseReason = "pointer" | "focus" | "hidden";

function runAction(action: NotificationAction, id: string): void {
  dismiss(id);
  void Promise.resolve()
    .then(() => action.run())
    .catch((error: unknown) => reportError(error, { source: "notification.action" }));
}

// @unit ui.notification-stack Render the global toast stack
// The stack is mounted beside the app, so boot failures can show while
// the shell is still loading. Errors are sticky; timed toasts pause while the
// pointer or focus is inside the stack, or while the tab is hidden. Details
// stay expanded when a repeated failure coalesces.
export function NotificationStack() {
  const items = useNotifications((state) => state.items);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const reasons = useRef<Record<PauseReason, boolean>>({
    pointer: false,
    focus: false,
    hidden: false,
  });
  const pausedAt = useRef<number | null>(null);

  const syncPause = useCallback(() => {
    const shouldPause = reasons.current.pointer || reasons.current.focus || reasons.current.hidden;
    const store = useNotifications.getState();
    if (shouldPause && pausedAt.current === null) {
      const at = Date.now();
      pausedAt.current = at;
      store.pause(at);
      return;
    }
    if (!shouldPause && pausedAt.current !== null) {
      const at = Date.now();
      store.resume(at);
      pausedAt.current = null;
    }
  }, []);

  const setReason = useCallback(
    (reason: PauseReason, value: boolean) => {
      reasons.current[reason] = value;
      syncPause();
    },
    [syncPause],
  );

  useEffect(() => {
    const onVisibility = (): void => setReason("hidden", document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (pausedAt.current !== null) {
        useNotifications.getState().resume(Date.now());
        pausedAt.current = null;
      }
    };
  }, [setReason]);

  useEffect(() => {
    const timer = setInterval(() => useNotifications.getState().sweep(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  if (items.length === 0) return null;

  const toggle = (id: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section
      data-pane-ade-slot="notification-stack"
      aria-label="Notifications"
      onPointerEnter={() => setReason("pointer", true)}
      onPointerLeave={() => setReason("pointer", false)}
      onFocusCapture={() => setReason("focus", true)}
      onBlurCapture={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          setReason("focus", false);
        }
      }}
    >
      {items.map((item) => (
        <NotificationItem
          key={item.id}
          item={item}
          expanded={expanded.has(item.id)}
          onToggle={() => toggle(item.id)}
        />
      ))}
    </section>
  );
}

interface NotificationItemProps {
  item: Notification;
  expanded: boolean;
  onToggle(): void;
}

function NotificationItem({ item, expanded, onToggle }: NotificationItemProps) {
  const detailsId = `${item.id}-details`;
  const action = item.action;
  const dismissOnEscape = (event: ReactKeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    dismiss(item.id);
  };
  return (
    <div
      role={item.severity === "error" ? "alert" : "status"}
      aria-live={item.severity === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      data-pane-ade-slot="notification"
      data-severity={item.severity}
    >
      <Icon name={item.severity === "error" ? ERROR_ICON : INFO_ICON} aria-hidden="true" />
      <div data-pane-ade-slot="notification-body">
        <p data-pane-ade-slot="notification-message">{item.message}</p>
        {item.details && (
          <>
            <Button
              size="xs"
              variant="ghost"
              data-pane-ade-slot="notification-details"
              aria-expanded={expanded}
              aria-controls={detailsId}
              onClick={onToggle}
              onKeyDown={dismissOnEscape}
            >
              {expanded ? "hide details" : "details"}
            </Button>
            <p id={detailsId} data-pane-ade-slot="notification-details-body" hidden={!expanded}>
              {item.details}
            </p>
          </>
        )}
        {item.count > 1 && <span data-pane-ade-slot="notification-count">×{item.count}</span>}
      </div>
      {action && (
        <Button
          size="xs"
          variant="outline"
          data-pane-ade-slot="notification-action"
          onClick={() => runAction(action, item.id)}
          onKeyDown={dismissOnEscape}
        >
          {action.label}
        </Button>
      )}
      <Button
        size="icon"
        variant="ghost"
        aria-label="Dismiss notification"
        data-pane-ade-slot="notification-dismiss"
        onClick={() => dismiss(item.id)}
        onKeyDown={dismissOnEscape}
      >
        <Icon name="x" />
      </Button>
    </div>
  );
}
