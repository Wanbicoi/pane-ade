import { z } from "zod";
import type { CommandRegistry } from "./commands.ts";
import { parseConfigOrThrow } from "./config-value.ts";
import { PaneAdeError } from "./errors.ts";

export interface KeyBinding {
  command: string;
  args?: Record<string, unknown>;
  scope?: string;
}

const bindingInputSchema = z.union(
  [
    z.string(),
    z.object({
      command: z.string(),
      args: z.unknown().optional(),
      scope: z
        .string()
        .refine((value) => value.trim() !== "", { message: "has invalid scope" })
        .optional(),
    }),
    z.null(),
  ],
  { error: "must be a command id, {command, args}, or null" },
);

/** A user binding as it appears in config: a command id, `{ command, args, scope }`, or null to unbind. */
export type KeyBindingInput = z.output<typeof bindingInputSchema>;

export interface KeymapConfig {
  leader: string;
  timeoutMs: number;
  bindings: Record<string, KeyBinding>;
}

const MODIFIER_ALIASES: Record<string, string> = {
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  opt: "alt",
  shift: "shift",
  meta: "meta",
  cmd: "meta",
  command: "meta",
  super: "meta",
  win: "meta",
};

const KEY_ALIASES: Record<string, string> = {
  esc: "esc",
  escape: "esc",
  space: "space",
  spacebar: "space",
  enter: "enter",
  return: "enter",
  tab: "tab",
  backspace: "backspace",
  bs: "backspace",
  delete: "delete",
  del: "delete",
  insert: "insert",
  ins: "insert",
  home: "home",
  end: "end",
  pageup: "pageup",
  pgup: "pageup",
  pagedown: "pagedown",
  pgdn: "pagedown",
  up: "up",
  arrowup: "up",
  down: "down",
  arrowdown: "down",
  left: "left",
  arrowleft: "left",
  right: "right",
  arrowright: "right",
  plus: "+",
};

const MODIFIER_ORDER = ["ctrl", "alt", "shift", "meta"] as const;

const RESERVED_COMBOS = new Set([
  "ctrl+w",
  "ctrl+t",
  "ctrl+n",
  "ctrl+l",
  "ctrl+shift+w",
  "ctrl+shift+t",
  "ctrl+tab",
  "ctrl+shift+tab",
  "meta+w",
  "meta+t",
  "meta+n",
  "meta+shift+w",
  "meta+shift+t",
  "f11",
  "alt+f4",
]);

const DEFAULT_LEADER = "ctrl+b";
const DEFAULT_TIMEOUT_MS = 5000;

// @unit core.normalize-chord Normalize one key chord
function normalizeChord(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;

  const segments = raw.split("+");
  let keyToken = (segments.pop() ?? "").trim();
  if (keyToken === "" && segments.length > 0) keyToken = "+";
  if (!keyToken) return null;

  const modifiers = new Set<string>();
  for (const segment of segments) {
    const token = segment.trim().toLowerCase();
    if (!token) continue;
    const modifier = MODIFIER_ALIASES[token];
    if (!modifier) return null;
    modifiers.add(modifier);
  }

  let key = keyToken;
  if (key.length === 1) {
    if (/[A-Z]/.test(key)) {
      modifiers.add("shift");
      key = key.toLowerCase();
    }
  } else {
    const lower = key.toLowerCase();
    const named = KEY_ALIASES[lower];
    if (named) {
      key = named;
    } else if (/^f([1-9]|1[0-2])$/.test(lower)) {
      key = lower;
    } else {
      return null;
    }
  }

  const ordered: string[] = MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier));
  ordered.push(key);
  return ordered.join("+");
}

// @unit core.normalize-sequence Normalize a key sequence
function normalizeSequence(input: string, leader: string): string | null {
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 3) return null;
  if (tokens.indexOf("<leader>") > 0) return null;

  const chords: string[] = [];
  for (const token of tokens) {
    if (token === "<leader>") {
      chords.push(leader);
      continue;
    }
    // @call core.normalize-chord Normalize chord
    const chord = normalizeChord(token);
    if (!chord) return null;
    chords.push(chord);
  }
  return chords.join(" ");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function addConfigIssue(ctx: z.RefinementCtx, path: PropertyKey[], message: string): void {
  ctx.addIssue({ code: "custom", path, message, params: { absolute: true } });
}

/** The command a binding names when the registry does not know it; an unbinding names none. */
function unknownCommand(binding: KeyBindingInput, registry: CommandRegistry): string | null {
  if (binding === null) return null;
  const command = typeof binding === "string" ? binding : binding.command;
  return registry.isCommandId(command) ? null : command;
}

function validateBinding(
  binding: KeyBindingInput,
  registry: CommandRegistry,
  ctx: z.RefinementCtx,
  path: PropertyKey[],
): void {
  if (binding === null) return;
  const command = typeof binding === "string" ? binding : binding.command;
  if (!registry.isCommandId(command)) {
    addConfigIssue(ctx, path, `keymap binding references unknown command "${command}"`);
    return;
  }
  if (typeof binding === "string") return;
  if (binding.args !== undefined && !isPlainObject(binding.args)) {
    addConfigIssue(ctx, path, `keymap binding for "${command}" has invalid args`);
    return;
  }
  try {
    registry.validateArgs(command, isPlainObject(binding.args) ? binding.args : undefined);
  } catch (error) {
    if (!(error instanceof PaneAdeError)) throw error;
    addConfigIssue(ctx, path, error.message);
  }
}

// @unit core.parse-binding Convert a validated binding input into a key binding
function toKeyBinding(binding: Exclude<KeyBindingInput, null>): KeyBinding {
  if (typeof binding === "string") return { command: binding };
  const args = isPlainObject(binding.args) ? binding.args : undefined;
  return {
    command: binding.command,
    ...(args === undefined ? {} : { args }),
    ...(binding.scope === undefined ? {} : { scope: binding.scope }),
  };
}

function knownSequence(sequence: string, leader: string): string {
  const normalized = normalizeSequence(sequence, leader);
  if (normalized === null) throw new PaneAdeError(`invalid keymap sequence "${sequence}"`);
  return normalized;
}

function keymapSchema(registry: CommandRegistry, defaults: Record<string, KeyBindingInput>) {
  return z
    .strictObject(
      {
        leader: z
          .string({ error: "must be a single chord such as ctrl+space" })
          .default(DEFAULT_LEADER)
          .transform((raw, ctx) => {
            const leader = normalizeChord(raw);
            if (leader === null) {
              addConfigIssue(
                ctx,
                ["leader"],
                `config "keymap.leader" must be a single chord such as "ctrl+space", got ${JSON.stringify(raw)}`,
              );
              return z.NEVER;
            }
            return leader;
          }),
        timeoutMs: z
          .number({ error: "must be an integer between 200 and 10000" })
          .int("must be an integer between 200 and 10000")
          .min(200, "must be an integer between 200 and 10000")
          .max(10000, "must be an integer between 200 and 10000")
          .default(DEFAULT_TIMEOUT_MS),
        bindings: z
          .record(z.string(), bindingInputSchema, { error: "must be an object" })
          .default({}),
      },
      { error: "must be an object" },
    )
    .superRefine((value, ctx) => {
      for (const sequence of Object.keys(defaults)) {
        if (normalizeSequence(sequence, value.leader) === null) {
          addConfigIssue(ctx, [], `invalid built-in keymap sequence "${sequence}"`);
        }
      }
      const userSequences = new Map<string, string>();
      for (const [sequence, binding] of Object.entries(value.bindings)) {
        const normalized = normalizeSequence(sequence, value.leader);
        if (normalized === null) {
          addConfigIssue(
            ctx,
            ["bindings", sequence],
            `config "keymap.bindings" has an invalid sequence "${sequence}" (use e.g. "<leader> p" or "ctrl+shift+p")`,
          );
        } else {
          const previous = userSequences.get(normalized);
          if (previous !== undefined) {
            addConfigIssue(
              ctx,
              ["bindings", sequence],
              `config "keymap.bindings" defines the same sequence twice: "${previous}" and "${sequence}"`,
            );
          }
          userSequences.set(normalized, sequence);
        }
        // The transform drops it with a warning, so it is not an issue here.
        if (unknownCommand(binding, registry) !== null) continue;
        validateBinding(binding, registry, ctx, ["bindings", sequence]);
      }
      for (const [sequence, binding] of Object.entries(defaults)) {
        if (binding === null) {
          addConfigIssue(ctx, [], `invalid built-in keymap binding for "${sequence}"`);
          continue;
        }
        validateBinding(binding, registry, ctx, []);
      }
    })
    .transform((value): { keymap: KeymapConfig; warnings: string[] } => {
      const warnings: string[] = [];
      const merged = new Map<string, Exclude<KeyBindingInput, null>>();
      for (const [sequence, binding] of Object.entries(defaults)) {
        if (binding === null) continue;
        merged.set(knownSequence(sequence, value.leader), binding);
      }
      for (const [sequence, binding] of Object.entries(value.bindings)) {
        const normalized = knownSequence(sequence, value.leader);
        const unknown = unknownCommand(binding, registry);
        if (unknown !== null) {
          // The pane that owned the command may be skipped or not installed; a default stays.
          warnings.push(`keymap binding "${sequence}" dropped: unknown command "${unknown}"`);
          continue;
        }
        if (binding === null) merged.delete(normalized);
        else merged.set(normalized, binding);
      }
      const bindings: Record<string, KeyBinding> = {};
      for (const [normalized, binding] of merged) {
        bindings[normalized] = toKeyBinding(binding);
      }
      for (const sequence of Object.keys(bindings)) {
        if (sequence.includes(" ")) continue;
        if (RESERVED_COMBOS.has(sequence)) {
          warnings.push(
            `keymap binding "${sequence}" uses a shortcut the browser/OS may reserve; it can fail outside pane-ade fullscreen`,
          );
        }
      }
      return {
        keymap: { leader: value.leader, timeoutMs: value.timeoutMs, bindings },
        warnings,
      };
    });
}

// @unit core.validate-keymap Validate and normalize the keymap
// The schema covers the shape and the leader default; the refinement
// normalizes sequences, rejects duplicates and checks command ids and args
// against the injected registry.
export function validateKeymap(
  raw: unknown,
  registry: CommandRegistry,
  defaults: Record<string, KeyBindingInput>,
): { keymap: KeymapConfig; warnings: string[] } {
  return parseConfigOrThrow(
    keymapSchema(registry, defaults),
    "keymap",
    raw === undefined ? {} : raw,
  );
}
