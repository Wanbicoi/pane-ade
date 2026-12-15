import { compilePatterns, matchPatterns } from "../shared/patterns.ts";

interface IgnoreMatcher {
  ignores(relativePath: string): boolean;
}

interface IgnoreOptions {
  ignore: readonly string[];
  /** `explorer.hidden`: applied only while hidden entries are hidden. */
  hidden: readonly string[];
  showHidden: boolean;
}

// @unit explorer.build-ignore-matcher Build the ignore matcher for one directory listing
// While hidden entries are hidden, the `hidden` patterns apply. Showing hidden
// entries skips them. The `ignore` patterns always apply and win: a `!pattern`
// can re-include a path `hidden` hid. No .gitignore file is read.
export function buildIgnoreMatcher(options: IgnoreOptions): IgnoreMatcher {
  // @call explorer.compile-ignore-pattern Normalize each config pattern
  const configRules = compilePatterns(options.ignore);
  const hiddenRules = options.showHidden ? [] : compilePatterns(options.hidden);
  return {
    ignores(relativePath) {
      const config = matchPatterns(configRules, relativePath);
      if (config !== null) return config;
      return matchPatterns(hiddenRules, relativePath) === true;
    },
  };
}
