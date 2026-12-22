import type { EditorView } from "@codemirror/view";
import { errorMessage } from "@pane-ade/sdk";
import { type CodeMirrorV, type ExParams, Vim } from "@replit/codemirror-vim";

/** What a vim ex command does to the pane that owns the editor it ran in. */
interface VimExHandlers {
  /** Write the file; resolves true when it is saved. */
  readonly save: () => Promise<boolean>;
  /** The pane holds edits that are not on disk. */
  readonly dirty: () => boolean;
  /** Keep the pane open and say why. */
  readonly refuse: (message: string) => void;
  /** Close the pane. Unsaved edits stay as a draft. */
  readonly close: () => void;
}

// Vim's ex table is global, shared by every editor, so each command finds its pane by view.
const handlersByView = new WeakMap<EditorView, VimExHandlers>();
let installed = false;

/**
 * Lets the ex commands `:w`, `:q`, `:wq` and `:x` reach the pane that owns `view`. Registering
 * again for a view replaces its handlers, and the entry goes with the view. A command whose
 * view has no handlers does nothing. The first call installs the commands in vim's ex table.
 */
// @unit editor.ex-command Let :w, :q, :wq and :x act on the pane that owns the editor
export function registerVimExHandlers(view: EditorView, handlers: Readonly<VimExHandlers>): void {
  installVimEx();
  handlersByView.set(view, handlers);
}

function installVimEx(): void {
  if (installed) return;
  installed = true;
  Vim.defineEx("write", "w", writeCommand);
  Vim.defineEx("quit", "q", quitCommand);
  Vim.defineEx("wq", "wq", writeQuitCommand);
  Vim.defineEx("xit", "x", exitCommand);
}

function handlersOf(cm: CodeMirrorV): VimExHandlers | undefined {
  return handlersByView.get(cm.cm6);
}

// @unit editor.ex-write Save the file for :w
function writeCommand(cm: CodeMirrorV): void {
  const handlers = handlersOf(cm);
  if (!handlers) return;
  handlers.save().catch((err: unknown) => handlers.refuse(errorMessage(err)));
}

// @unit editor.ex-quit Close the pane for :q, or refuse while it has unsaved edits
function quitCommand(cm: CodeMirrorV, params: ExParams): void {
  const handlers = handlersOf(cm);
  if (!handlers) return;
  if (handlers.dirty() && params.argString !== "!") {
    handlers.refuse("No write since last change (:q! to close anyway)");
    return;
  }
  handlers.close();
}

// @unit editor.ex-wq Save, then close the pane for :wq
function writeQuitCommand(cm: CodeMirrorV): void {
  const handlers = handlersOf(cm);
  if (!handlers) return;
  saveThenClose(handlers, handlers.save());
}

// @unit editor.ex-xit Save when there are edits, then close the pane for :x
function exitCommand(cm: CodeMirrorV): void {
  const handlers = handlersOf(cm);
  if (!handlers) return;
  saveThenClose(handlers, handlers.dirty() ? handlers.save() : Promise.resolve(true));
}

function saveThenClose(handlers: VimExHandlers, saved: Promise<boolean>): void {
  saved
    .then((ok) => {
      if (ok) handlers.close();
    })
    .catch((err: unknown) => handlers.refuse(errorMessage(err)));
}
