// Pure JSON helpers shared by the main config and a user pane's config. Kept free of node
// imports so the core root stays importable from browser code.

const UNSAFE_MERGE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Objects merge key by key; arrays and scalars in `local` replace the base value.
export function mergeConfig(
  base: Record<string, unknown>,
  local: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...base };
  for (const [key, value] of Object.entries(local)) {
    if (UNSAFE_MERGE_KEYS.has(key)) continue;
    const current = merged[key];
    merged[key] =
      isJsonObject(current) && isJsonObject(value) ? mergeConfig(current, value) : value;
  }
  return merged;
}
