export function nextVersion(current: string, bump: string): string {
  if (/^\d+\.\d+\.\d+$/.test(bump)) return bump;
  const [major = 0, minor = 0, patch = 0] = current.split(".").map(Number);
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
