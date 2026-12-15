import { beforeEach, describe, expect, test } from "bun:test";
import { seedStore } from "@pane-ade/ui";
import { type Notification, NotificationStack, useNotifications } from "@pane-ade/ui/host";
import { renderToStaticMarkup } from "react-dom/server";

function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: "toast_test",
    key: "test",
    message: "something failed",
    details: "something failed: because",
    severity: "error",
    count: 1,
    createdAt: 0,
    expiresAt: null,
    ...overrides,
  };
}

function render(notifications: readonly Notification[]): string {
  seedStore(useNotifications, { items: notifications });
  return renderToStaticMarkup(<NotificationStack />);
}

beforeEach(() => {
  seedStore(useNotifications, { items: [] });
});

describe("NotificationStack", () => {
  test("renders nothing when there is no notification", () => {
    expect(render([])).toBe("");
  });

  test("renders an error as an alert with summary, details, count, action and dismiss", () => {
    const html = render([
      notification({
        count: 2,
        action: { label: "Retry", run: () => {} },
      }),
    ]);

    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain('data-pane-ade-slot="notification"');
    expect(html).toContain('data-severity="error"');
    expect(html).toContain("something failed");
    expect(html).toContain("×2");
    expect(html).toContain('data-pane-ade-slot="notification-details"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="toast_test-details"');
    expect(html).toContain('data-pane-ade-slot="notification-details-body"');
    expect(html).toContain("something failed: because");
    expect(html).toContain("Retry");
    expect(html).toContain('aria-label="Dismiss notification"');
    expect(html).not.toContain("autofocus");
  });

  test("renders a warning as a polite status", () => {
    const html = render([
      notification({ severity: "warning", details: null, message: "refresh failed" }),
    ]);

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('data-severity="warning"');
  });

  test("renders no details button when the details add nothing", () => {
    const html = render([notification({ details: null })]);

    expect(html).not.toContain('data-pane-ade-slot="notification-details"');
    expect(html).not.toContain('data-pane-ade-slot="notification-details-body"');
  });

  test("keeps the oldest first and the newest last", () => {
    const html = render([
      notification({ id: "toast_old", key: "old", message: "older failure", details: null }),
      notification({ id: "toast_new", key: "new", message: "newer failure", details: null }),
    ]);

    expect(html.indexOf("older failure")).toBeLessThan(html.indexOf("newer failure"));
  });

  test("carries the stack slot and the accessibility label", () => {
    const html = render([notification()]);

    expect(html).toContain('data-pane-ade-slot="notification-stack"');
    expect(html).toContain('aria-label="Notifications"');
  });
});
