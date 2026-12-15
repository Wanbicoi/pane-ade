import picomatch from "picomatch";

interface PatternRule {
  negated: boolean;
  match: (path: string) => boolean;
}

type PatternRules = readonly PatternRule[];

const GLOB_OPTIONS = { dot: true } as const;

// @unit explorer.compile-ignore-pattern Normalize a config ignore pattern
// A leading `!` re-includes, a trailing `/` hides the subtree, and a
// pattern without a slash matches at any depth, so config patterns read like
// .gitignore lines.
function compilePattern(raw: string): PatternRule | null {
  let body = raw.trim();
  if (body.length === 0) return null;
  const negated = body.startsWith("!");
  if (negated) body = body.slice(1).trim();
  if (body.length === 0) return null;
  if (body.endsWith("/")) body = `${body}**`;
  if (!body.includes("/")) body = `**/${body}`;
  return { negated, match: picomatch(body, GLOB_OPTIONS) };
}

export function compilePatterns(patterns: readonly string[]): PatternRules {
  return patterns.map(compilePattern).filter((rule): rule is PatternRule => rule !== null);
}

export function matchPatterns(rules: PatternRules, relativePath: string): boolean | null {
  let decision: boolean | null = null;
  for (const rule of rules) {
    if (!rule.match(relativePath)) continue;
    decision = !rule.negated;
  }
  return decision;
}
