export interface CoalesceOptions {
  intervalMs: number;
  maxChars: number;
}

export const DEFAULT_COALESCE: CoalesceOptions = { intervalMs: 12, maxChars: 64 * 1024 };

type TimerHandle = number | ReturnType<typeof setTimeout>;

interface CoalesceClock {
  set(callback: () => void, ms: number): TimerHandle;
  clear(handle: TimerHandle): void;
}

const REAL_CLOCK: CoalesceClock = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle),
};

/**
 * NOTE: Batches PTY output into bounded frames. The first chunk after idle goes out at
 * once, so typing echoes with no added latency. Callers flush before emitting any
 * non-output event so those events never overtake output.
 */
export class OutputCoalescer {
  private pending = "";
  private timer: TimerHandle | null = null;

  constructor(
    private readonly emit: (data: string) => void,
    private readonly options: CoalesceOptions = DEFAULT_COALESCE,
    private readonly clock: CoalesceClock = REAL_CLOCK,
  ) {}

  // @unit terminal.coalesce-push Add PTY output to the current batch
  // Sends at once when idle, otherwise joins the batch that goes out
  // when the window closes or the batch reaches `maxChars`.
  push(data: string): void {
    if (data.length === 0) return;
    if (this.timer === null) {
      this.emit(data);
      this.arm();
      return;
    }
    this.pending += data;
    if (this.pending.length >= this.options.maxChars) this.flush();
  }

  // @unit terminal.coalesce-flush Send pending output now
  flush(): void {
    if (this.pending.length === 0) return;
    const data = this.pending;
    this.pending = "";
    this.emit(data);
  }

  // @unit terminal.coalesce-dispose Drop pending output and close the window
  dispose(): void {
    if (this.timer !== null) this.clock.clear(this.timer);
    this.timer = null;
    this.pending = "";
  }

  private arm(): void {
    this.timer = this.clock.set(() => {
      this.timer = null;
      if (this.pending.length === 0) return;
      this.flush();
      this.arm();
    }, this.options.intervalMs);
  }
}
