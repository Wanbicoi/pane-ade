import { errorMessage, newId } from "@pane-ade/core";
import { create, type StoreApi, type UseBoundStore } from "zustand";

export type NotificationSeverity = "error" | "warning" | "info";

export interface NotificationAction {
  readonly label: string;
  run(): void | Promise<void>;
}

export interface NotificationInput {
  /** Collapsed one-line summary. Capped at 200 characters by the store. */
  readonly message: string;
  /** Full cause chain. Capped at 4096; omit when it adds nothing. */
  readonly details?: string;
  /** NOTE: Defaults to "error": a bare notification is a failure the user should see. */
  readonly severity?: NotificationSeverity;
  /** Stable identity for coalescing. Defaults to `${severity}\0${message}`. */
  readonly key?: string;
  /** 0 or null keeps it until dismissed. Omit for the severity default. */
  readonly timeoutMs?: number | null;
  readonly action?: NotificationAction;
}

export interface Notification {
  readonly id: string;
  readonly key: string;
  readonly message: string;
  readonly details: string | null;
  readonly severity: NotificationSeverity;
  readonly count: number;
  readonly createdAt: number;
  readonly expiresAt: number | null;
  readonly action?: NotificationAction;
}

export interface NotificationStore {
  readonly items: readonly Notification[];
  /** The new id, the existing id on coalesce, or null when rate-limited. */
  notify(input: NotificationInput): string | null;
  dismiss(id: string): void;
  clear(): void;
  sweep(now: number): void;
  pause(now: number): void;
  /** Resume frozen expiries; a timed item added while paused keeps its full time. */
  resume(now: number): void;
}

export interface ReportErrorOptions {
  readonly severity?: NotificationSeverity;
  readonly key?: string;
  readonly timeoutMs?: number | null;
  readonly action?: NotificationAction;
  /** Console prefix, for example "trpc.pane.create". Not shown in the toast. */
  readonly source?: string;
}

const SUMMARY_LIMIT = 200;
const DETAILS_LIMIT = 4096;
const MAX_VISIBLE = 4;
const RATE_LIMIT_MS = 1000;
const WARNING_TIMEOUT_MS = 6000;
const INFO_TIMEOUT_MS = 4000;

function limit(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function timeoutFor(
  severity: NotificationSeverity,
  requested: number | null | undefined,
): number | null {
  if (requested === null) return null;
  if (requested !== undefined) return requested > 0 ? requested : null;
  if (severity === "error") return null;
  if (severity === "warning") return WARNING_TIMEOUT_MS;
  return INFO_TIMEOUT_MS;
}

// @unit ui.notifications Own the client's toast notifications
// One store for the whole client. A notification coalesces with a
// visible one by key, keeps the first summary and details, and counts repeats.
// Errors are sticky; warnings and info expire. Timed items freeze while the
// stack is paused and resume with their remaining time. The store is a factory
// so tests can control the clock.
/** @public Test seam: create an isolated store with a controllable clock. */
export function createNotificationStore(
  now: () => number = Date.now,
): UseBoundStore<StoreApi<NotificationStore>> {
  let paused = false;
  const remaining = new Map<string, number>();
  const dismissedAt = new Map<string, number>();

  return create<NotificationStore>((set, get) => ({
    items: [],

    notify(input) {
      const severity = input.severity ?? "error";
      const message = limit(input.message.trim(), SUMMARY_LIMIT) || "Notification";
      const rawDetails = input.details?.trim();
      const details = rawDetails ? limit(rawDetails, DETAILS_LIMIT) : "";
      const key = input.key ?? `${severity}\u0000${message}`;
      const at = now();
      const timeout = timeoutFor(severity, input.timeoutMs);

      for (const [dismissedKey, dismissedAtMs] of dismissedAt) {
        if (at - dismissedAtMs >= RATE_LIMIT_MS) dismissedAt.delete(dismissedKey);
      }

      const items = get().items;
      const existing = items.find((item) => item.key === key);
      if (existing) {
        if (paused && timeout !== null) remaining.set(existing.id, timeout);
        set({
          items: items.map((item) =>
            item.id === existing.id
              ? {
                  ...item,
                  count: item.count + 1,
                  expiresAt: timeout === null || paused ? null : at + timeout,
                }
              : item,
          ),
        });
        return existing.id;
      }

      const dismissedAtMs = dismissedAt.get(key);
      if (dismissedAtMs !== undefined && at - dismissedAtMs < RATE_LIMIT_MS) return null;

      const id = newId("toast");
      const item: Notification = {
        id,
        key,
        message,
        details: details && details !== message ? details : null,
        severity,
        count: 1,
        createdAt: at,
        expiresAt: timeout === null || paused ? null : at + timeout,
        ...(input.action ? { action: input.action } : {}),
      };
      if (paused && timeout !== null) remaining.set(id, timeout);

      const next = [...items, item];
      const overflow = next.length - MAX_VISIBLE;
      if (overflow > 0) {
        for (const evicted of next.slice(0, overflow)) remaining.delete(evicted.id);
        set({ items: next.slice(overflow) });
      } else {
        set({ items: next });
      }
      return id;
    },

    dismiss(id) {
      const item = get().items.find((entry) => entry.id === id);
      if (!item) return;
      dismissedAt.set(item.key, now());
      remaining.delete(id);
      set((state) => ({ items: state.items.filter((entry) => entry.id !== id) }));
    },

    clear() {
      remaining.clear();
      dismissedAt.clear();
      set({ items: [] });
    },

    sweep(at) {
      if (paused) return;
      const items = get().items;
      const expired = items.filter((item) => item.expiresAt !== null && item.expiresAt <= at);
      if (expired.length === 0) return;
      for (const item of expired) {
        dismissedAt.set(item.key, at);
        remaining.delete(item.id);
      }
      const expiredIds = new Set(expired.map((item) => item.id));
      set({ items: items.filter((item) => !expiredIds.has(item.id)) });
    },

    pause(at) {
      if (paused) return;
      paused = true;
      set((state) => ({
        items: state.items.map((item) => {
          if (item.expiresAt === null) return item;
          remaining.set(item.id, Math.max(0, item.expiresAt - at));
          return { ...item, expiresAt: null };
        }),
      }));
    },

    resume(at) {
      if (!paused) return;
      paused = false;
      set((state) => ({
        items: state.items.map((item) => {
          const left = remaining.get(item.id);
          if (left === undefined) return item;
          remaining.delete(item.id);
          return { ...item, expiresAt: at + left };
        }),
      }));
    },
  }));
}

// rules: TS-34 exception — a zustand hook must be a stable module singleton;
// the factory is the test seam and creating an empty store has no side effect.
export const useNotifications = createNotificationStore();

// @unit ui.notify Add a toast notification without logging
export function notify(input: NotificationInput): string | null {
  return useNotifications.getState().notify(input);
}

// @unit ui.dismiss-notification Remove one toast by id
export function dismiss(id: string): void {
  useNotifications.getState().dismiss(id);
}

// @unit ui.clear-notifications Remove every toast
export function clearNotifications(): void {
  useNotifications.getState().clear();
}

// @unit ui.report-error Log a failure once and show it in the toast stack
// The summary is the outer message's first line; the details are the
// full `errorMessage` chain. A non-Error value uses the full message for both.
// The console line is the only log; callers must not log the same failure again.
export function reportError(error: unknown, options: ReportErrorOptions = {}): string | null {
  const full = errorMessage(error);
  const firstLine = error instanceof Error ? (error.message.split("\n")[0]?.trim() ?? "") : "";
  const message = limit(firstLine || full, SUMMARY_LIMIT);
  const details = limit(full, DETAILS_LIMIT);
  const { source = "app", ...toastOptions } = options;
  const severity = toastOptions.severity ?? "error";
  const log = severity === "error" ? console.error : console.warn;
  log(`[pane-ade] ${source}: ${full}`, error);
  return notify({
    ...toastOptions,
    message,
    ...(details !== message ? { details } : {}),
  });
}
