interface ParsedCommit {
  readonly type: string;
  readonly scope: string | undefined;
  readonly breaking: boolean;
  readonly description: string;
  /** What a user does to move to this change, from a `BREAKING CHANGE:` footer. */
  readonly migration: string | undefined;
}

const SECTIONS: readonly { readonly type: string; readonly title: string }[] = [
  { type: "feat", title: "Features" },
  { type: "fix", title: "Fixes" },
  { type: "perf", title: "Performance" },
  { type: "refactor", title: "Refactors" },
];

const SUBJECT = /^(?<type>[a-z]+)(?:\((?<scope>[^)]+)\))?(?<breaking>!)?: (?<description>.+)$/;
/** The conventional-commit footer; its text runs to a blank line or the next trailer (`Refs: #4`). */
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: (?<text>.+(?:\n(?![\w-]+(?:: | #)).+)*)/m;

/**
 * Read a conventional commit message: its first line is the subject, and a
 * `BREAKING CHANGE: <what to do>` footer in its body marks it breaking and says how to migrate.
 * Anything that is not a conventional commit is not a change worth listing.
 * @public Asserted by the changelog tests.
 */
export function parseCommit(message: string): ParsedCommit | undefined {
  const [subject = "", ...body] = message.trim().split("\n");
  const groups = SUBJECT.exec(subject.trim())?.groups;
  if (groups === undefined) return undefined;
  const { type, scope, breaking, description } = groups;
  if (type === undefined || description === undefined) return undefined;
  const footer = BREAKING_FOOTER.exec(body.join("\n"))?.groups?.text;
  const migration = footer?.replace(/\s+/g, " ").trim();
  return {
    type,
    scope,
    breaking: breaking === "!" || migration !== undefined,
    description,
    migration,
  };
}

function line({ scope, description }: ParsedCommit): string {
  return scope === undefined ? `- ${description}` : `- **${scope}:** ${description}`;
}

function breakingLine(commit: ParsedCommit): string {
  return commit.migration === undefined
    ? line(commit)
    : `${line(commit)}\n  Migrate: ${commit.migration}`;
}

// @unit core.render-changes Group commit messages into the sections a changelog shows
// Breaking changes first, each with its migration step, then features, fixes, performance
// and refactors. A message that is not a conventional commit, or has another type, is left out. The release
// script writes this under a version heading and the doctor shows it for what is not released.
/** @public Read by the doctor's server side; asserted by the changelog tests. */
export function renderChanges(messages: readonly string[]): string {
  const commits = messages.flatMap((message) => parseCommit(message) ?? []);
  const parts: string[] = [];
  const breaking = commits.filter((commit) => commit.breaking);
  if (breaking.length > 0)
    parts.push(`### Breaking changes\n\n${breaking.map(breakingLine).join("\n")}`);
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
  readonly messages: readonly string[];
}): string {
  return `## ${input.version} - ${input.date}\n\n${renderChanges(input.messages)}\n`;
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

// @unit core.commits-since-release List the commit messages since the newest `v*` tag
// With no tag yet, the newest commits stand in (all of them, or `limit`). The release
// script and the doctor ask the same question here, so what the doctor lists as
// unreleased is what the next release would write.
export async function commitsSinceRelease(
  run: RunInCheckout,
  limit?: number,
): Promise<{ since: string | undefined; messages: string[] }> {
  const since = await run(["describe", "--tags", "--abbrev=0", "--match", "v*"]);
  const range = since === undefined ? [] : [`${since}..HEAD`];
  const cap = limit === undefined ? [] : [`-n${limit}`];
  // A record separator ends each message, since a body has blank lines of its own.
  const log = await run(["log", "--no-merges", "--format=%B%x1e", ...cap, ...range]);
  const messages = log?.split("\x1e").map((message) => message.trim()) ?? [];
  return { since, messages: messages.filter((message) => message !== "") };
}
