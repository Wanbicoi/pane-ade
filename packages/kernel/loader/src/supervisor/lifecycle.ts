import { paneLog } from "../pane-log.ts";
import type { PanePackageStatus } from "./types.ts";

interface LifecycleOptions {
  id: string;
  startupTimeoutMs: number;
  /** Called when a child misses the startup deadline, so it cannot linger. */
  killChild: () => void | Promise<void>;
}

// @unit loader.pane-lifecycle Track a supervised pane's status and readiness
// The caller may never await `ready()`; the rejection is observed here
// so a startup failure does not become an unhandled rejection.
export class PaneLifecycle {
  private status: PanePackageStatus = "starting";
  private settle: { resolve(): void; reject(error: Error): void } | null = null;
  private firstReady: Promise<void> = Promise.resolve();
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private starts = 0;

  constructor(private readonly options: LifecycleOptions) {}

  get state(): PanePackageStatus {
    return this.status;
  }

  get startCount(): number {
    return this.starts;
  }

  ready(): Promise<void> {
    return this.firstReady;
  }

  isSettling(): boolean {
    return this.settle !== null;
  }

  armReady(): void {
    this.firstReady = new Promise<void>((resolve, reject) => {
      this.settle = { resolve, reject };
    });
    this.firstReady.catch(() => {});
    if (this.startupTimer) clearTimeout(this.startupTimer);
    this.startupTimer = setTimeout(() => {
      if (this.settle !== null) {
        this.fail(
          `did not become ready within ${this.options.startupTimeoutMs}ms (activate() must return; workspaces are available only after it returns)`,
        );
        void this.options.killChild();
      }
    }, this.options.startupTimeoutMs);
    void this.firstReady
      .finally(() => {
        if (this.startupTimer) clearTimeout(this.startupTimer);
      })
      .catch(() => {});
  }

  markRunning(): number {
    this.status = "running";
    this.settle?.resolve();
    this.settle = null;
    this.starts += 1;
    return this.starts;
  }

  markStarting(): void {
    this.status = "starting";
  }

  markStopped(): void {
    this.status = "stopped";
    this.settle = null;
    this.firstReady = Promise.resolve();
  }

  fail(reason: string): void {
    this.status = "failed";
    paneLog(this.options.id).error(reason);
    this.settle?.reject(new Error(reason));
    this.settle = null;
  }

  clearStartupTimer(): void {
    if (this.startupTimer) clearTimeout(this.startupTimer);
  }
}
