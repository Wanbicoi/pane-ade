import type { ZodType } from "zod";

// @unit loader.market-parse-or-throw Validate untrusted marketplace input or name the first problem
// Every file the marketplace reads is untrusted. The error names what
// failed and the failing path, so the user can fix the index or a pane's
// package.json instead of seeing a bare schema error.
export function parseOrThrow<T>(schema: ZodType<T>, raw: unknown, what: string): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const at = issue && issue.path.length > 0 ? ` at ${issue.path.join(".")}` : "";
    throw new Error(`invalid ${what}${at}: ${issue?.message ?? "unknown problem"}`);
  }
  return parsed.data;
}
