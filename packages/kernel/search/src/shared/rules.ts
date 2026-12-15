import { z } from "zod";

/*
 * NOTE: Directories and binary extensions search skips by default, as gitignore
 * patterns. They are the default of `search.ignore`, so the user sees and
 * edits them instead of a list hidden in the server.
 */
export const DEFAULT_SEARCH_IGNORE: readonly string[] = [
  ".turbo/",
  ".next/",
  ".nuxt/",
  ".svelte-kit/",
  ".cache/",
  ".venv/",
  ".cargo/",
  ".hg/",
  ".svn/",
  "__pycache__/",
  "node_modules/",
  "dist/",
  "build/",
  "out/",
  "coverage/",
  "target/",
  "vendor/",
  ...[
    "ico",
    "pdf",
    "zip",
    "gz",
    "tar",
    "br",
    "zst",
    "woff",
    "woff2",
    "ttf",
    "otf",
    "eot",
    "mp3",
    "wav",
    "mov",
    "m4v",
    "ogv",
    "db",
    "sqlite",
    "sqlite3",
    "so",
    "dylib",
    "dll",
    "exe",
    "wasm",
    "node",
    "class",
    "jar",
  ].map((extension) => `*.${extension}`),
];

/** What one search run skips: the config's ignore and hidden patterns plus the per-query `showHidden` switch. */
export const searchRulesSchema = z.object({
  ignore: z.array(z.string()).readonly(),
  hidden: z.array(z.string()).readonly(),
  showHidden: z.boolean(),
});

export type SearchRules = z.infer<typeof searchRulesSchema>;

export const DEFAULT_SEARCH_RULES: SearchRules = {
  ignore: DEFAULT_SEARCH_IGNORE,
  hidden: [],
  showHidden: false,
};
