#!/usr/bin/env bun
/**
 * Checks the theme sources under scripts/gen/themes/:
 * - the shared base (`shared/`) styles every documented `data-pane-ade-slot`, so every
 *   style starts from a complete look and holds only the rules where it differs;
 * - no shared or style source uses `!important` (the app's structure layer is the only
 *   place for it) or a literal colour (colours live in the palettes, as roles and hues).
 * That every palette sets every role is checked by the theme generator.
 *
 * `docs/gen/css-hooks/README.md` (generated on demand) owns the slot list. The one
 * exception is `theme-slots.structural.ts`: slots that only lay things out and have
 * nothing to theme. There is no baseline of known gaps.
 *
 * Usage: `bun scripts/check/theme-slots.ts`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { walkFiles } from "../lib/fs.ts";
import { STRUCTURAL_SLOTS } from "./theme-slots.structural.ts";

const ROOT = join(import.meta.dir, "../..");
const README = join(ROOT, "docs", "gen", "css-hooks", "README.md");
const THEMES = join(ROOT, "scripts", "gen", "themes");
const SHARED = join(THEMES, "shared");
const STYLES = join(THEMES, "styles");

export function slotsInReadme(text: string): string[] {
  const start = text.indexOf("## Slot index");
  if (start < 0) return [];
  const end = text.indexOf("\n## ", start + 1);
  const section = text.slice(start, end < 0 ? undefined : end);
  return [...section.matchAll(/^\| `([a-z0-9-]+)`/gm)].map((match) => match[1] ?? "");
}

export function slotsInTheme(text: string): Set<string> {
  return new Set(
    [...text.matchAll(/data-pane-ade-slot="([a-z0-9-]+)"/g)].map((match) => match[1] ?? ""),
  );
}

export function missingSlots(slots: readonly string[], styled: ReadonlySet<string>): string[] {
  return slots.filter((slot) => !styled.has(slot)).sort();
}

/** `!important` declarations and literal colours (hex, rgb(), hsl()) outside comments. */
export function forbiddenInSource(css: string): string[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const found: string[] = [];
  if (/!important/.test(code)) found.push("!important");
  const literal = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/.exec(code);
  if (literal) found.push(`literal colour ${literal[0]}`);
  return found;
}

interface CssRule {
  readonly selector: string;
  readonly families: ReadonlySet<string>;
}

/** The property a declaration belongs to, with longhands folded into their shorthand. */
function family(property: string): string {
  if (/^border-.*radius$/.test(property)) return "border-radius";
  const group = /^(background|border|outline|padding|margin)(-|$)/.exec(property);
  return group?.[1] ?? property;
}

/** Top-level rules (at-rule blocks skipped), one entry per selector of a selector list. */
export function topLevelRules(css: string): CssRule[] {
  return topLevelBlocks(css.replace(/\/\*[\s\S]*?\*\//g, ""))
    .filter((block) => !block.head.startsWith("@"))
    .flatMap((block) => {
      const families = new Set(
        [...block.body.matchAll(/(?:^|;)\s*([a-z-]+)\s*:/g)].map((match) => family(match[1] ?? "")),
      );
      return block.head
        .split(",")
        .map((selector) => ({ selector: selector.replace(/\s+/g, " ").trim(), families }));
    });
}

/** Each outermost `head { body }` of the code, at-rules included. */
function topLevelBlocks(code: string): { head: string; body: string }[] {
  const blocks: { head: string; body: string }[] = [];
  let depth = 0;
  let headStart = 0;
  let bodyStart = 0;
  for (let at = 0; at < code.length; at++) {
    if (code[at] === "{") {
      if (depth === 0) bodyStart = at + 1;
      depth++;
    } else if (code[at] === "}") {
      depth--;
      if (depth === 0) {
        blocks.push({
          head: code.slice(headStart, bodyStart - 1).trim(),
          body: code.slice(bodyStart, at),
        });
        headStart = at + 1;
      }
    }
  }
  return blocks;
}

/**
 * Styles written as complete themes before the shared base existed. Each sets its own
 * value for nearly every shared state, so the restating rule below would only add noise;
 * a style built on the shared base is never listed here.
 */
const COMPLETE_STYLES: Readonly<Record<string, string>> = {
  // Ends when tui is rewritten as overrides of the shared base, like styles/minimal.
  tui: "written whole before the shared base; its look is pinned against the original",
};

const PLAIN_SLOT = /^\[data-pane-ade-slot="[a-z0-9-]+"\]$/;
const STATE_SUFFIX = /^(?:\[[^\]]+\]|:[a-z-]+(?:\([^)]*\))?)+$/;

/** The last compound of a selector, the element it styles; brackets and parentheses kept whole. */
function subjectOf(selector: string): { context: string; subject: string } {
  let depth = 0;
  let cut = 0;
  for (let at = 0; at < selector.length; at++) {
    const char = selector[at] ?? "";
    if ("[(".includes(char)) depth++;
    else if ("])".includes(char)) depth--;
    else if (depth === 0 && " >+~".includes(char)) cut = at + 1;
  }
  return { context: selector.slice(0, cut).trim(), subject: selector.slice(cut) };
}

/** A shared rule that styles `plain`'s slot in a state, a context, or both. */
function narrows(plain: string, shared: string): boolean {
  const { context, subject } = subjectOf(shared);
  if (!subject.startsWith(plain)) return false;
  const suffix = subject.slice(plain.length);
  return suffix === "" ? context !== "" : STATE_SUFFIX.test(suffix);
}

/**
 * A style's rule on a plain slot wins over every shared rule for that slot, its states and the
 * contexts it sits in included, since the shared base sits in a lower layer. Each property
 * such a rule sets that a shared rule for a state or a context of the slot also sets must be
 * set again in the style's rule for that same selector.
 */
export function wipedStates(shared: readonly CssRule[], style: readonly CssRule[]): string[] {
  const found = style
    .filter((rule) => PLAIN_SLOT.test(rule.selector))
    .flatMap((plain) =>
      shared
        .filter((narrower) => narrows(plain.selector, narrower.selector))
        .flatMap((narrower) => hiddenProperties(plain, narrower, style)),
    );
  return [...new Set(found)];
}

/** The properties `plain` sets over `narrower` that the style does not set again for it. */
function hiddenProperties(plain: CssRule, narrower: CssRule, style: readonly CssRule[]): string[] {
  return [...narrower.families]
    .filter((property) => plain.families.has(property))
    .filter(
      (property) =>
        !style.some((rule) => rule.selector === narrower.selector && rule.families.has(property)),
    )
    .map((property) => `${plain.selector} sets ${property}, so set it in ${narrower.selector}`);
}

function cssFiles(dir: string): string[] {
  return existsSync(dir) ? [...walkFiles(dir, (name) => name.endsWith(".css"))].sort() : [];
}

function key(file: string): string {
  return relative(ROOT, file).split(sep).join("/");
}

function ensureReadme(): void {
  if (existsSync(README)) return;
  const run = Bun.spawnSync({
    cmd: ["bun", join(ROOT, "scripts", "gen", "css-hooks.ts")],
    stdout: "inherit",
    stderr: "inherit",
  });
  if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
}

function main(): void {
  ensureReadme();
  const documented = slotsInReadme(readFileSync(README, "utf8"));
  const slots = documented.filter((slot) => !(slot in STRUCTURAL_SLOTS));
  const failures = Object.keys(STRUCTURAL_SLOTS)
    .filter((slot) => !documented.includes(slot))
    .map((slot) => `structural exemption for unknown slot: ${slot}`);

  const shared = cssFiles(SHARED);
  const styled = new Set(shared.flatMap((file) => [...slotsInTheme(readFileSync(file, "utf8"))]));
  const missing = missingSlots(slots, styled);
  if (missing.length > 0) {
    failures.push(`the shared base leaves unstyled: ${missing.join(", ")}`);
  }
  for (const file of [...shared, ...cssFiles(STYLES)]) {
    for (const problem of forbiddenInSource(readFileSync(file, "utf8"))) {
      failures.push(`${key(file)}: ${problem}`);
    }
  }
  const sharedRules = shared.flatMap((file) => topLevelRules(readFileSync(file, "utf8")));
  for (const style of existsSync(STYLES) ? readdirSync(STYLES) : []) {
    if (style in COMPLETE_STYLES) continue;
    const files = cssFiles(join(STYLES, style));
    const styleRules = files.flatMap((file) => topLevelRules(readFileSync(file, "utf8")));
    for (const problem of wipedStates(sharedRules, styleRules)) {
      failures.push(`styles/${style}: ${problem}`);
    }
  }

  if (failures.length > 0) {
    for (const failure of failures) console.error(`[theme-slots] ${failure}`);
    console.error(
      "[theme-slots] style a new slot in scripts/gen/themes/shared/ (or list it in theme-slots.structural.ts if it only lays things out); colours come from palette roles, and only the app's structure layer uses !important",
    );
    process.exit(1);
  }
  console.log(`[theme-slots] ${slots.length} slots covered by the shared base`);
}

if (import.meta.main) main();
