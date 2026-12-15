import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const BIOME = join(ROOT, "node_modules", ".bin", "biome");

export function formatWithBiome(file: string, source: string): string {
  const proc = Bun.spawnSync({
    cmd: [BIOME, "format", "--stdin-file-path", file],
    stdin: new TextEncoder().encode(source),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) throw new Error(`biome format failed: ${proc.stderr.toString()}`);
  return proc.stdout.toString();
}
