import type { AcpUsage } from "../shared/index.ts";

function shortCount(tokens: number): string {
  const trim = (value: number): string => String(Math.round(value * 10) / 10);
  if (tokens >= 1_000_000) return `${trim(tokens / 1_000_000)}M`;
  if (tokens >= 1000) return `${trim(tokens / 1000)}k`;
  return String(tokens);
}

// @unit acp.format-usage Write the context usage as "42k / 200k", with the exact figures to hover
// An agent that reports a window of no size has nothing to compare, so it shows nothing.
export function formatUsage(usage: AcpUsage | null): { label: string; title: string } | undefined {
  if (usage === null || usage.size <= 0) return undefined;
  const percent = Math.round((usage.used / usage.size) * 100);
  return {
    label: `${shortCount(usage.used)} / ${shortCount(usage.size)}`,
    title: `${usage.used.toLocaleString("en-US")} of ${usage.size.toLocaleString("en-US")} tokens in the context window (${percent}%)`,
  };
}
