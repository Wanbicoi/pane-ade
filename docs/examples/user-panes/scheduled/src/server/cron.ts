import { Cron } from "croner";

export function nextCronRun(expression: string): Date | null {
  const cron = new Cron(expression, { paused: true, mode: "5-part" });
  try {
    return cron.nextRun();
  } finally {
    cron.stop();
  }
}
