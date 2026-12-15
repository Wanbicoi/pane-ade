import type { KeyBinding, KeymapConfig, Pane } from "@pane-ade/core";
import { useEffect, useRef } from "react";
import { clientState } from "./active.ts";
import { runCommand } from "./workbench.ts";

const MODIFIER_KEYS = new Set(["shift", "control", "alt", "meta"]);

interface KeymapScopeState {
  readonly panes: readonly Pane[];
  readonly surfacePanes: readonly Pane[];
  readonly focusedPaneId: string | null;
}

// @unit ui.focused-pane-type Find the type of the focused pane
// A dock pane holds focus like a tiled one, so a scoped binding must
// see it even though it lives outside the workspace layout.
/** @public Checked against the store in tests. */
export function focusedPaneType(state: KeymapScopeState): string | undefined {
  const focused =
    state.panes.find((pane) => pane.id === state.focusedPaneId) ??
    state.surfacePanes.find((pane) => pane.id === state.focusedPaneId);
  return focused?.type;
}

// @unit ui.event-chord Normalize a keyboard event
export function eventChord(event: KeyboardEvent): string | null {
  if (event.isComposing) return null;
  const rawKey = event.key;
  if (rawKey.length === 0 || MODIFIER_KEYS.has(rawKey.toLowerCase())) return null;

  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push("ctrl");
  if (event.altKey) modifiers.push("alt");
  if (event.metaKey) modifiers.push("meta");

  let key: string;
  let shifted = false;
  // With Alt a Mac types another character for a letter (Option+G is ©), so the letter
  // is read from its physical key instead.
  const physical = /^Key([A-Z])$/.exec(event.code)?.[1];
  if (event.altKey && physical !== undefined) {
    key = physical.toLowerCase();
    shifted = event.shiftKey;
  } else if (rawKey.length === 1 && rawKey !== " ") {
    // NOTE: A space is one character but has its own config name, handled with the named keys.
    if (/[A-Z]/.test(rawKey)) {
      key = rawKey.toLowerCase();
      shifted = true;
    } else {
      key = rawKey.toLowerCase();
    }
  } else {
    switch (rawKey) {
      case " ":
        key = "space";
        break;
      case "Escape":
        key = "esc";
        break;
      case "Enter":
        key = "enter";
        break;
      case "Tab":
        key = "tab";
        break;
      case "Backspace":
        key = "backspace";
        break;
      case "Delete":
        key = "delete";
        break;
      case "ArrowUp":
        key = "up";
        break;
      case "ArrowDown":
        key = "down";
        break;
      case "ArrowLeft":
        key = "left";
        break;
      case "ArrowRight":
        key = "right";
        break;
      case "PageUp":
        key = "pageup";
        break;
      case "PageDown":
        key = "pagedown";
        break;
      case "Home":
        key = "home";
        break;
      case "End":
        key = "end";
        break;
      default:
        key = /^F([1-9]|1[0-2])$/.test(rawKey) ? rawKey.toLowerCase() : "";
    }
    if (!key) return null;
    shifted = event.shiftKey;
  }

  if (shifted) modifiers.push("shift");
  return `${[...modifiers, key].join("+")}`;
}

// @unit ui.is-editable-target Check for an editable focus target
function isEditableTarget(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null;
  if (!element) return false;
  return (
    element.isContentEditable ||
    element.tagName === "INPUT" ||
    element.tagName === "TEXTAREA" ||
    element.tagName === "SELECT"
  );
}

const leaderEscapes = new WeakSet<KeyboardEvent>();

// @unit ui.leader-escape Tell a repeated leader from a leader that starts a sequence
// A leader pressed twice, with no binding on that pair, is not a shortcut: the
// keymap lets the second one through so the focused pane receives the leader chord.
export function isLeaderEscape(event: KeyboardEvent): boolean {
  return leaderEscapes.has(event);
}

// @unit ui.keymap Install the global keymap
// Leader chords and direct bindings from pane-ade.json, registered on a
// capture-phase window listener so they win over xterm.
export function useKeymap(config: KeymapConfig | null): void {
  const pendingRef = useRef(false);
  // The chords typed so far in the running sequence, the leader first.
  const typedRef = useRef("");
  const timerRef = useRef<number | null>(null);

  // @call ui.event-chord Normalize key chords
  useEffect(() => {
    if (!config) return;
    const globalBindings = new Map<string, KeyBinding>();
    const scopedBindings = new Map<string, KeyBinding>();
    for (const [sequence, binding] of Object.entries(config.bindings)) {
      if (binding.scope) scopedBindings.set(`${binding.scope}\u0000${sequence}`, binding);
      else globalBindings.set(sequence, binding);
    }
    const leader = config.leader;
    // Every proper prefix of a bound sequence: a chord that reaches one keeps the sequence open.
    const prefixes = new Set<string>();
    for (const sequence of Object.keys(config.bindings)) {
      const chords = sequence.split(" ");
      for (let end = 1; end < chords.length; end++) prefixes.add(chords.slice(0, end).join(" "));
    }

    const resolve = (sequence: string): { binding: KeyBinding; scoped: boolean } | undefined => {
      const state = clientState();
      const scope = focusedPaneType(state);
      if (scope) {
        const scoped = scopedBindings.get(`${scope}\u0000${sequence}`);
        if (scoped) return { binding: scoped, scoped: true };
      }
      const binding = globalBindings.get(sequence);
      return binding ? { binding, scoped: false } : undefined;
    };

    const disarm = (): void => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
      pendingRef.current = false;
      typedRef.current = "";
      clientState().setPendingSequence("");
    };

    const arm = (typed: string): void => {
      pendingRef.current = true;
      typedRef.current = typed;
      clientState().setPendingSequence(typed);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(disarm, config.timeoutMs);
    };

    const onKeydown = (event: KeyboardEvent): void => {
      if (event.repeat) return;
      const chord = eventChord(event);
      if (!chord) return;

      if (pendingRef.current) {
        const typed = typedRef.current;
        const sequence = `${typed} ${chord}`;
        const resolved = resolve(sequence);
        if (!resolved && prefixes.has(sequence)) {
          event.preventDefault();
          event.stopPropagation();
          arm(sequence);
          return;
        }
        disarm();
        if (!resolved && typed === leader && chord === leader) {
          // @call ui.leader-escape Let the repeated leader reach the focused pane
          leaderEscapes.add(event);
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (resolved) runCommand(resolved.binding.command, resolved.binding.args);
        return;
      }

      const editable = isEditableTarget(event.target);
      const hasModifier = event.ctrlKey || event.altKey || event.metaKey;

      const resolved = resolve(chord);
      if (resolved && (resolved.scoped || !editable || hasModifier)) {
        event.preventDefault();
        event.stopPropagation();
        runCommand(resolved.binding.command, resolved.binding.args);
        return;
      }

      if (chord === leader) {
        event.preventDefault();
        event.stopPropagation();
        arm(leader);
      }
    };

    const onBlur = (): void => {
      if (pendingRef.current) disarm();
    };

    const options: AddEventListenerOptions = { capture: true };
    window.addEventListener("keydown", onKeydown, options);
    window.addEventListener("blur", onBlur, options);
    return () => {
      window.removeEventListener("keydown", onKeydown, options);
      window.removeEventListener("blur", onBlur, options);
      disarm();
    };
  }, [config]);
}
