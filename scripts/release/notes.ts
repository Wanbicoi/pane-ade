// Print one release's notes: `bun scripts/release/notes.ts <version>`. The release workflow
// publishes them as the GitHub release body, so GitHub and CHANGELOG.md say the same thing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { releaseNotes } from "./changelog.ts";

const version = process.argv[2];
if (version === undefined) throw new Error("usage: bun scripts/release/notes.ts <version>");
const changelog = readFileSync(join(import.meta.dir, "..", "..", "CHANGELOG.md"), "utf8");
process.stdout.write(releaseNotes(changelog, version));
