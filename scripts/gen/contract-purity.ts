import { readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/**
 * Import specifiers a contract file may use besides its own folder: zod, the
 * SDK shared entry, and another pane's published contract (`@pane-ade/contracts/<id>`),
 * which resolves from the config folder too.
 */
const ALLOWED_PACKAGES = new Set(["zod", "@pane-ade/sdk"]);
const ALLOWED_PREFIX = "@pane-ade/contracts/";

export function listContractFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listContractFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/**
 * True when `target` is `dir` itself or below it. Compares path segments through
 * `relative`, so a sibling whose name shares a prefix (`contract-utils` beside
 * `contract`) is outside.
 * @public Exported for the containment edge tests.
 */
/** @public used by the tests only; knip ignores test files. */
export function isInsideDirectory(dir: string, target: string): boolean {
  const rel = relative(dir, target);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

/**
 * Reasons a contract folder is not self-contained: a relative import that leaves
 * the folder, or a package import other than zod, @pane-ade/sdk and @pane-ade/contracts/<id>.
 * Empty when the folder can be copied verbatim for a user pane.
 */
export function contractPurityErrors(id: string, dir: string): string[] {
  const errors: string[] = [];
  for (const file of listContractFiles(dir).filter((name) => /\.tsx?$/.test(name))) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      const specifier = match[1] ?? "";
      if (specifier.startsWith(".")) {
        if (!isInsideDirectory(dir, resolve(dirname(file), specifier))) {
          errors.push(`${id}: ${file} imports ${specifier}, which leaves the contract folder`);
        }
      } else if (!ALLOWED_PACKAGES.has(specifier) && !specifier.startsWith(ALLOWED_PREFIX)) {
        errors.push(
          `${id}: ${file} imports ${specifier}; a contract may import only zod, @pane-ade/sdk and @pane-ade/contracts/<id>`,
        );
      }
    }
  }
  return errors;
}
