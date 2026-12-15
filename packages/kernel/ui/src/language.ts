import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import type { Extension } from "@codemirror/state";

// The language-data registry has no Nix grammar, so this adds the community one.
const nixDescription = LanguageDescription.of({
  name: "Nix",
  extensions: ["nix"],
  load: async () => (await import("@replit/codemirror-lang-nix")).nix(),
});
const registry = [...languages, nixDescription];

// @unit ui.load-language Load the syntax grammar for a file on demand
/* Grammars load on demand through the language-data registry: the metadata
 * ships once, and each grammar is a dynamic import that only runs when a
 * matching file is opened. `load()` caches the result (and in-flight load)
 * per language, so switching back is free. */
export function loadLanguage(path: string | null): Promise<Extension> | null {
  if (!path) return null;
  // NOTE: Extensions in the registry are lowercase; filename patterns (Dockerfile,
  // PKGBUILD) are case-sensitive, so try the raw path first.
  const description =
    LanguageDescription.matchFilename(registry, path) ??
    LanguageDescription.matchFilename(registry, path.toLowerCase());
  if (!description) return null;
  return description.load().catch((err: unknown) => {
    console.warn(`language: failed to load language for ${path}`, err);
    return [];
  });
}
