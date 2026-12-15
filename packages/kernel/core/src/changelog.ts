interface ParsedCommit {
  readonly type: string;
  readonly scope: string | undefined;
  readonly breaking: boolean;
  readonly description: string;
}

const SECTIONS: readonly { readonly type: string; readonly title: string }[] = [
  { type: "feat", title: "Features" },
  { type: "fix", title: "Fixes" },
  { type: "perf", title: "Performance" },
  { type: "refactor", title: "Refactors" },
];

const SUBJECT = /^(?<type>[a-z]+)(?:\((?<scope>[^)]+)\))?(?<breaking>!)?: (?<description>.+)$/;

/**
 * Read a conventional-commit subject; anything else is not a change worth listing.
 * @public Asserted by the changelog tests.
 */
export function parseCommit(subject: string): ParsedCommit | undefined {
  const groups = SUBJECT.exec(subject.trim())?.groups;
  if (groups === undefined) return undefined;
  const { type, scope, breaking, description } = groups;
  if (type === undefined || description === undefined) return undefined;
  return { type, scope, breaking: breaking === "!", description };
}

function line({ scope, description }: ParsedCommit): string {
  return scope === undefined ? `- ${description}` : `- **${scope}:** ${description}`;
}

// @unit core.render-changes Group commit subjects into the sections a changelog shows
// Breaking changes first, then features, fixes, performance and refactors. A subject
// that is not a conventional commit, or has another type, is left out. The release
// script writes this under a version heading and the doctor shows it for what is not released.
/** @public Read by the doctor's server side; asserted by the changelog tests. */
export function renderChanges(subjects: readonly string[]): string {
  const commits = subjects.flatMap((subject) => parseCommit(subject) ?? []);
  const parts: string[] = [];
  const breaking = commits.filter((commit) => commit.breaking);
  if (breaking.length > 0) parts.push(`### Breaking changes\n\n${breaking.map(line).join("\n")}`);
  for (const { type, title } of SECTIONS) {
    const own = commits.filter((commit) => commit.type === type);
    if (own.length > 0) parts.push(`### ${title}\n\n${own.map(line).join("\n")}`);
  }
  return parts.length === 0 ? "No listed changes." : parts.join("\n\n");
}

// @unit core.render-entry Write one release's changelog entry: a version heading over its changes
// The heading is `## <version> - <date>`; `parseChangelog` reads it back, and the two live
// side by side so the format is written and read in one place.
export function renderEntry(input: {
  readonly version: string;
  readonly date: string;
  readonly subjects: readonly string[];
}): string {
  return `## ${input.version} - ${input.date}\n\n${renderChanges(input.subjects)}\n`;
}

const HEADING = /^(\S+) - (.+)$/;

// @unit core.parse-changelog Read the newest releases back out of a changelog file, newest first
/** @public Read by the doctor's server side; asserted by the changelog tests. */
export function parseChangelog(
  text: string,
  limit = Number.POSITIVE_INFINITY,
): { version: string; date: string; body: string }[] {
  const sections = text.split(/^## /m).slice(1);
  return sections.slice(0, limit).flatMap((section) => {
    const [heading = "", ...rest] = section.split("\n");
    const match = HEADING.exec(heading.trim());
    if (match?.[1] === undefined || match[2] === undefined) return [];
    return [{ version: match[1], date: match[2], body: rest.join("\n").trim() }];
  });
}

type RunInCheckout = (args: readonly string[]) => Promise<string | undefined>;

// @unit core.commits-since-release List the commit subjects since the newest `v*` tag
// With no tag yet, the newest commits stand in (all of them, or `limit`). The release
// script and the doctor ask the same question here, so what the doctor lists as
// unreleased is what the next release would write.
export async function commitsSinceRelease(
  run: RunInCheckout,
  limit?: number,
): Promise<{ since: string | undefined; subjects: string[] }> {
  const since = await run(["describe", "--tags", "--abbrev=0", "--match", "v*"]);
  const range = since === undefined ? [] : [`${since}..HEAD`];
  const cap = limit === undefined ? [] : [`-n${limit}`];
  const log = await run(["log", "--no-merges", "--format=%s", ...cap, ...range]);
  return { since, subjects: log?.split("\n").filter((subject) => subject !== "") ?? [] };
}
