import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";

/*
 * NOTE: Where the host's own `@pane-ade/*` packages live on disk. The loader resolves them
 * by name when the workspace links them, and falls back to its sibling folder
 * for the browser kernel, which a server-side package deliberately does not
 * depend on.
 */
const SIBLINGS: Readonly<Record<string, string>> = {
  ui: join(import.meta.dir, "..", "..", "ui"),
};

type HostPackage = "sdk" | "ui" | "core";

const hostPackageManifestSchema = z.object({
  /** NOTE: Subpath exports are strings in host packages; anything else is "not exported". */
  exports: z.union([z.record(z.string(), z.unknown()), z.string()]).optional(),
  main: z.string().optional(),
});

export function hostPackageDir(name: HostPackage): string {
  try {
    return dirname(Bun.resolveSync(`@pane-ade/${name}/package.json`, import.meta.dir));
  } catch {
    const sibling = SIBLINGS[name];
    if (sibling !== undefined && existsSync(join(sibling, "package.json"))) return sibling;
    throw new Error(`cannot locate the @pane-ade/${name} package`);
  }
}

export function hostPackageEntry(specifier: string): string {
  const [, name, ...rest] = specifier.split("/");
  if (name !== "sdk" && name !== "ui" && name !== "core") {
    throw new Error(`not a host package: ${specifier}`);
  }
  const dir = hostPackageDir(name);
  const parsed = hostPackageManifestSchema.safeParse(
    JSON.parse(readFileSync(join(dir, "package.json"), "utf8")),
  );
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`invalid package.json at ${dir}: ${issue?.message ?? "unknown problem"}`);
  }
  const manifest = parsed.data;
  const key = rest.length === 0 ? "." : `./${rest.join("/")}`;
  const target =
    typeof manifest.exports === "object" ? manifest.exports[key] : (manifest.main ?? undefined);
  if (typeof target !== "string") throw new Error(`${specifier} is not exported`);
  return resolve(dir, target);
}
