import { describe, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { bundlingPlugin } from "./helper-bundle.ts";
import { ripgrepPackage } from "./ripgrep-package.ts";

/*
 * The helper that is sent to a host carries no `claude` or `codex` program, and has no way to fetch
 * one: a host's chats run the `claude` or `codex` the host has, named in `CLAUDE_CODE_EXECUTABLE`
 * or `CODEX_PATH`. What is bundled is read from the build's own list of input files.
 */
const ENTRY = join(import.meta.dir, "host-entry.ts");
const ROOT = join(import.meta.dir, "../..");

const metafileSchema = z.object({ inputs: z.record(z.string(), z.unknown()) });

/** The packages of `node_modules` a bundle takes files from. */
function packagesOf(files: readonly string[]): Set<string> {
  const names = new Set<string>();
  for (const file of files) {
    const found = /node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/.exec(file);
    if (found?.[1]) names.add(found[1]);
  }
  return names;
}

async function bundle() {
  const { plugin, ripgrep } = await bundlingPlugin();
  const result = await Bun.build({
    entrypoints: [ENTRY],
    root: ROOT,
    target: "bun",
    metafile: true,
    plugins: [plugin],
  });
  if (!result.success) throw new Error(`the helper does not bundle: ${result.logs.join("\n")}`);
  const files = Object.keys(metafileSchema.parse(result.metafile).inputs);
  const code = (await Promise.all(result.outputs.map((output) => output.text()))).join("\n");
  return { files, code, ripgrep };
}

describe("the helper's contents", () => {
  test("embeds no claude or codex program, and no package that carries or downloads one", async () => {
    const { files, code, ripgrep } = await bundle();
    const packages = [...packagesOf(files)];
    // The reading finds packages at all: the Claude adapter's own is among them.
    expect(packages).toContain("@anthropic-ai/claude-agent-sdk");
    // `@agentclientprotocol/codex-acp` is the adapter (JavaScript, the helper's `agent-codex`); the Codex program is `@openai/codex` and its platform packages.
    expect(
      packages.filter(
        (name) => /^@openai\/|codex/.test(name) && name !== "@agentclientprotocol/codex-acp",
      ),
    ).toEqual([]);
    // The adapters (JavaScript) are the helper's own; their per-platform program packages are not.
    expect(
      packages.filter(
        (name) =>
          /^@anthropic-ai\/claude-(agent-sdk-|code)/.test(name) &&
          name !== "@anthropic-ai/claude-agent-sdk",
      ),
    ).toEqual([]);
    // The one native program is the ripgrep the build takes in for its platform: that exact file (from `node_modules`
    // or, with no install, the tarball unpacked under `dist/cache`), once. No other native file, and no file of
    // another platform's ripgrep package.
    const real = (file: string): string => {
      const path = resolve(ROOT, file);
      try {
        return realpathSync(path);
      } catch {
        return path;
      }
    };
    const expected = real(ripgrep);
    expect(files.filter((file) => real(file) === expected)).toHaveLength(1);
    expect(
      files.filter((file) => /\.(node|exe|so|dylib|dll)$/.test(file) && real(file) !== expected),
    ).toEqual([]);
    expect(
      files.filter(
        (file) => /ripgrep-[a-z0-9]+-[a-z0-9]+\/bin\//.test(file) && real(file) !== expected,
      ),
    ).toEqual([]);
    expect(packages.filter((name) => /ripgrep/.test(name))).toEqual(
      packages.includes(ripgrepPackage("linux-x64").name) ? [ripgrepPackage("linux-x64").name] : [],
    );
    // The adapter package is one module of the bundle; outside it nothing names a Codex program or its download.
    const modules = code.split(/^(?=\/\/ (?:node_modules|packages|scripts)\/)/m);
    const isAdapter = (module: string) =>
      /^\/\/ node_modules\/.*\/@agentclientprotocol\/codex-acp\//.test(module);
    const outside = modules.filter((module) => !isAdapter(module)).join("");
    expect(outside).not.toMatch(
      /@openai\/codex|codex-acp|downloadCodex|github\.com\/openai\/codex/,
    );
    expect(files.filter((file) => file.includes("codex-program"))).toEqual([]);
    // Inside it, `@openai/codex` is only the fallback `require.resolve("@openai/codex/bin/codex.js")` taken
    // when `CODEX_PATH` is not set (the helper always sets it, and the package is not in the bundle, so the
    // fallback fails instead of running anything) and the adapter's own `package.json` dependency line.
    const inside = modules.filter(isAdapter).join("");
    expect(inside.length).toBeGreaterThan(0);
    const mentions = inside.match(/@openai\/codex[^"\s]*/g) ?? [];
    expect(
      mentions.filter((text) => text !== "@openai/codex/bin/codex.js" && text !== "@openai/codex"),
    ).toEqual([]);
    expect(inside.match(/@openai\/codex(?!\/bin\/codex\.js)/g)?.length ?? 0).toBeLessThanOrEqual(1);
  });
});
