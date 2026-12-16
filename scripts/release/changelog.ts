import { parseChangelog } from "@pane-ade/core/changelog";

/** A semver `x.y.z`, optionally with a pre-release tag such as `-beta.1`. */
export const VERSION_PATTERN = String.raw`\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?`;

export function nextVersion(current: string, bump: string): string {
  if (new RegExp(`^${VERSION_PATTERN}$`).test(bump)) return bump;
  // A bump starts from the release part: 0.1.0-beta.1 with patch is 0.1.1.
  const [major = 0, minor = 0, patch = 0] = (current.split("-")[0] ?? "").split(".").map(Number);
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  if (bump === "patch") return `${major}.${minor}.${patch + 1}`;
  throw new Error(`expected patch, minor, major or x.y.z, got "${bump}"`);
}

export const CHANGELOG_HEADER = `# Changelog

Every release of pane-ade, newest first. Each entry is written at release time from the
conventional commits since the previous tag; do not edit an entry by hand.
`;

export function prependEntry(existing: string, entry: string): string {
  const firstRelease = existing.search(/^## /m);
  const header =
    firstRelease === -1 ? existing.trimEnd() : existing.slice(0, firstRelease).trimEnd();
  const older = firstRelease === -1 ? "" : `\n${existing.slice(firstRelease)}`;
  return `${header}\n\n${entry}${older}`;
}

/** The body of one release's changelog entry, which the GitHub release shows as its notes. */
export function releaseNotes(changelog: string, version: string): string {
  const entry = parseChangelog(changelog).find((release) => release.version === version);
  if (entry === undefined) throw new Error(`CHANGELOG.md has no entry for ${version}`);
  return `${entry.body}\n`;
}
