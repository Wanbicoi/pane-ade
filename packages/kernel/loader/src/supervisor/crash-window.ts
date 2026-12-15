interface CrashWindowOptions {
  maxRestarts: number;
  windowMs: number;
  backoffMs: number;
  now: () => number;
}

interface CrashRecord {
  count: number;
  delay: number;
  exhausted: boolean;
}

// @unit loader.crash-window Track crashes inside a rolling window
// A crash is stamped with the injected clock; entries older than the
// window are dropped before the count decides whether to restart or give up.
export class CrashWindow {
  private readonly crashes: number[] = [];

  constructor(private readonly options: CrashWindowOptions) {}

  record(): CrashRecord {
    const now = this.options.now();
    this.crashes.push(now);
    while (this.crashes.length > 0 && now - (this.crashes[0] ?? now) > this.options.windowMs) {
      this.crashes.shift();
    }
    const count = this.crashes.length;
    return {
      count,
      delay: this.options.backoffMs * 2 ** (count - 1),
      exhausted: count > this.options.maxRestarts,
    };
  }

  reset(): void {
    this.crashes.length = 0;
  }
}
