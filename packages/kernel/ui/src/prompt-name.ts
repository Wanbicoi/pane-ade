import { workbench } from "./workbench.ts";

/**
 * The user's answer to a name prompt: a typed name, or `null` when the field was left
 * empty (which means the caller's `emptyMeans`, such as giving the name back).
 */
interface NameAnswer {
  name: string | null;
}

// @unit ui.prompt-name Ask the user for a name, suggesting the default instead of forcing one
// The prompt is the shell search turned into a text box: it shows `fallback` as the
// suggestion, and an empty answer resolves `{ name: null }`, which the caller reads as
// `emptyMeans`. Resolves null when the user gives up.
export async function promptName(
  label: string,
  fallback: string,
  emptyMeans: string = `keeps “${fallback}”`,
): Promise<NameAnswer | null> {
  // @call ui.pick Ask for the name as free text
  const chosen = await workbench.pick({
    kind: "name",
    options: { default: fallback, placeholder: `${label} (empty ${emptyMeans})` },
  });
  if (!chosen) return null;
  const typed = typeof chosen.value === "string" ? chosen.value.trim() : "";
  return { name: typed === "" ? null : typed };
}
