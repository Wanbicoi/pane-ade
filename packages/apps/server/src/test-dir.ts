import { rmSync } from "node:fs";

/**
 * Removes a scratch folder. Windows frees a stopped child's files a moment after its exit, so
 * the removal is retried until it succeeds or the wait ends, and then fails with its own error.
 */
export async function removeScratch(dir: string): Promise<void> {
  const deadline = Date.now() + 5000;
  for (;;) {
    try {
      return rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await Bun.sleep(50);
    }
  }
}
