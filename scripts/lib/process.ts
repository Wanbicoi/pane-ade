interface SpawnOptions {
  readonly cwd?: string;
  readonly env?: Record<string, string | undefined>;
}

interface CapturedRun {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly ms: number;
}

export async function runCommand(
  command: readonly string[],
  options: SpawnOptions = {},
): Promise<void> {
  const proc = Bun.spawn([...command], { ...options, stdout: "inherit", stderr: "inherit" });
  const exitCode = await proc.exited;
  if (exitCode !== 0) throw new Error(`${command[0]} exited with code ${exitCode}`);
}

export async function runCaptured(
  command: readonly string[],
  options: SpawnOptions = {},
): Promise<CapturedRun> {
  const started = performance.now();
  const child = Bun.spawn([...command], { ...options, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const ok = (await child.exited) === 0;
  return { ok, stdout, stderr, ms: Math.round(performance.now() - started) };
}

export function startPiped(
  command: readonly string[],
  options: SpawnOptions = {},
): Bun.Subprocess<"ignore", "pipe", "pipe"> {
  return Bun.spawn([...command], { ...options, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
}
