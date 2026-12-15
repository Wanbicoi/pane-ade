import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { z } from "zod";
import { parseOrThrow } from "./parse.ts";

export interface Detection {
  kind: "process" | "fs-write" | "network" | "eval" | "env" | "dynamic-import";
  file: string;
  line: number;
  text: string;
}

export interface InspectSummary {
  id: string;
  version: string;
  slot: string | null;
  /** What the pane says it needs. Disclosure only; nothing enforces it. */
  capabilities: string[];
  files: { path: string; bytes: number }[];
  totalBytes: number;
  detected: Detection[];
}

export interface Preview extends InspectSummary {
  commit: string;
  repo: string;
  ref: string | null;
}

export interface UpdateDiff {
  fromCommit: string;
  toCommit: string;
  capabilitiesAdded: string[];
  capabilitiesRemoved: string[];
  detectedAdded: Detection[];
  detectedRemoved: Detection[];
}

function detectionKey(detection: Detection): string {
  return `${detection.kind}|${detection.file}|${detection.text}`;
}

export function diffSummaries(
  before: InspectSummary,
  after: InspectSummary,
  from: string,
  to: string,
): UpdateDiff {
  const beforeKeys = new Set(before.detected.map(detectionKey));
  const afterKeys = new Set(after.detected.map(detectionKey));
  return {
    fromCommit: from,
    toCommit: to,
    capabilitiesAdded: after.capabilities.filter((item) => !before.capabilities.includes(item)),
    capabilitiesRemoved: before.capabilities.filter((item) => !after.capabilities.includes(item)),
    detectedAdded: after.detected.filter((item) => !beforeKeys.has(detectionKey(item))),
    detectedRemoved: before.detected.filter((item) => !afterKeys.has(detectionKey(item))),
  };
}

const panePackageJsonSchema = z.object({
  version: z.string().optional(),
  "pane-ade": z
    .object({
      id: z.string().optional(),
      slot: z.string().optional(),
      capabilities: z.array(z.unknown()).optional(),
    })
    .optional(),
});

const SCANNED = /\.(?:[cm]?[jt]sx?)$/;
const MAX_SCAN_BYTES = 512 * 1024;

const PATTERNS: readonly { kind: Detection["kind"]; pattern: RegExp }[] = [
  {
    kind: "process",
    pattern:
      /\bchild_process\b|\bBun\.spawn(?:Sync)?\b|\bBun\.\$|\bexecSync\b|\bexecFile(?:Sync)?\b|\bspawnSync?\s*\(/,
  },
  {
    kind: "fs-write",
    pattern:
      /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|rmSync|unlink|unlinkSync|rename|renameSync|mkdirSync|cpSync|Bun\.write)\b/,
  },
  {
    kind: "network",
    pattern:
      /\bfetch\s*\(|\bnew\s+WebSocket\b|node:(?:net|http|https|http2|dgram|tls)\b|\bBun\.(?:connect|listen|serve)\b|\bXMLHttpRequest\b/,
  },
  { kind: "eval", pattern: /\beval\s*\(|\bnew\s+Function\s*\(/ },
  { kind: "env", pattern: /\bprocess\.env\b|\bBun\.env\b/ },
  { kind: "dynamic-import", pattern: /\bimport\s*\(\s*(?:[`"']https?:|[A-Za-z_$])/ },
];

function* walkFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walkFiles(path);
    else if (entry.isFile()) yield path;
  }
}

// @unit loader.market-inspect Summarize a pane folder without running any of its code
// Reports the declared capabilities, the file list and size, and what
// a line-by-line scan of the source detects: process spawning, filesystem
// writes, network use, eval, environment access and dynamic imports. The scan
// is a hint for the reader, not a proof: obfuscated code evades it.
export function inspectPane(dir: string): InspectSummary {
  const manifest = parseOrThrow(
    panePackageJsonSchema,
    JSON.parse(readFileSync(join(dir, "package.json"), "utf8")),
    `package.json in ${dir}`,
  );
  const files: InspectSummary["files"] = [];
  const detected: Detection[] = [];
  for (const file of walkFiles(dir)) {
    const rel = relative(dir, file).split(sep).join("/");
    const bytes = statSync(file).size;
    files.push({ path: rel, bytes });
    if (!SCANNED.test(file) || bytes > MAX_SCAN_BYTES) continue;
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((text, index) => {
        for (const { kind, pattern } of PATTERNS) {
          if (pattern.test(text)) {
            detected.push({ kind, file: rel, line: index + 1, text: text.trim().slice(0, 120) });
          }
        }
      });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const declared = manifest["pane-ade"]?.capabilities;
  return {
    id: manifest["pane-ade"]?.id ?? "",
    version: manifest.version ?? "0.0.0",
    slot: manifest["pane-ade"]?.slot ?? null,
    capabilities: Array.isArray(declared)
      ? declared.filter((item): item is string => typeof item === "string")
      : [],
    files,
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    detected,
  };
}
