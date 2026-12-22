import { foldGutter, foldKeymap, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { errorMessage, parsePaneConfig } from "@pane-ade/sdk";
import {
  Button,
  Card,
  CardBody,
  closePanes,
  loadLanguage,
  type Pane,
  setPaneView,
  syntaxStyle,
  trpcSend,
  useFileWatch,
  useFileWorkspaceId,
  usePaneHandlers,
  usePaneView,
  useRestoreFlash,
  useSelectionSource,
} from "@pane-ade/ui";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";
import { vim } from "@replit/codemirror-vim";
import { minimalSetup } from "codemirror";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { type EditorPaneConfig, editorPaneDefinition } from "../shared/index.ts";
import { readFile, writeFile } from "./api.ts";
import { editorBaseTheme } from "./codemirror.ts";
import { parseEditorCursor } from "./cursor-view.ts";
import { decideDiskChange } from "./disk-change.ts";
import { LOAD_ANNOTATION, marksDirty } from "./document-load.ts";
import { dropDraft, loadDraft, markPaneClean, markPaneDirty, saveDraft } from "./drafts.ts";
import { FilePathForm } from "./FilePathForm.tsx";
import { createFindPanel } from "./find-panel.ts";
import { linkClickExtension } from "./links.ts";
import { clearRestoredLine, markRestoredLine, restoredLineExtension } from "./restored-line.ts";
import { editorSelection } from "./selection.ts";
import { applyYankOnFocus, setYankTarget, yankTargetOf } from "./vim-clipboard.ts";
import { registerVimExHandlers } from "./vim-ex.ts";

const INDENT_GUIDE = "var(--pane-ade-editor-indent-guide, rgba(139, 148, 165, 0.25))";
const INDENT_GUIDE_ACTIVE = "var(--pane-ade-editor-indent-guide-active, rgba(139, 148, 165, 0.6))";

/*
 * The file the editor body shows: nothing configured, a read in flight, a read
 * failure, or the text (which CodeMirror mirrors). Save and link failures are
 * separate because they do not replace the document.
 */
export type EditorDocument =
  | { kind: "empty" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; text: string };

// @unit editor.editor-pane Edit files with CodeMirror (headless)
export function EditorPane({ pane }: { pane: Pane }): ReactElement {
  const config = parsePaneConfig(editorPaneDefinition, pane.config);
  const configuredPath = config.path ?? null;
  const configuredLine = config.line ?? null;
  const configuredCol = config.col ?? null;
  const wrap = config.wrap === true;
  const vimOn = config.vim !== false;
  const yankTarget = yankTargetOf(config);

  // NOTE: The pane config owns the file; the input is only an edit buffer until it
  // sends `pane.update`. The pane is keyed by path, so a new file resets it.
  const path = configuredPath;
  // @call ui.use-file-workspace-id Find the workspace (so the host) the file is on
  const workspaceId = useFileWorkspaceId(pane);
  const [document, setDocument] = useState<EditorDocument>({ kind: "empty" });
  const [dirty, setDirty] = useState<boolean>(
    () => loadDraft(pane.id, configuredPath)?.dirty === true,
  );
  const [pathInput, setPathInput] = useState(configuredPath ?? "");
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  const [changedOnDisk, setChangedOnDisk] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const saveRef = useRef<() => Promise<boolean>>(() => Promise.resolve(false));
  const languageComp = useRef(new Compartment());
  const wrapComp = useRef(new Compartment());
  const vimComp = useRef(new Compartment());
  const configRef = useRef(config);
  configRef.current = config;
  const pathRef = useRef<string | null>(path);
  const dirtyRef = useRef<boolean>(dirty);
  pathRef.current = path;
  dirtyRef.current = dirty;

  // The header marks unsaved edits; a pane that goes away takes its mark with it.
  useEffect(() => {
    if (dirty) markPaneDirty(pane.id);
    else markPaneClean(pane.id);
  }, [dirty, pane.id]);
  useEffect(() => () => markPaneClean(pane.id), [pane.id]);
  // @call ui.use-pane-view Read where the cursor was last put
  const storedView = usePaneView(pane.id);
  const restoredAt = storedView?.restoredAt;
  const cursorRef = useRef(parseEditorCursor(storedView?.view));
  cursorRef.current = parseEditorCursor(storedView?.view);
  const appliedRestore = useRef<number | undefined>(undefined);
  // @call ui.use-restore-flash Mark the line a restore landed on for a moment
  const flashing = useRestoreFlash(pane.id);
  // @call ui.selection-source Tell the selection toolbar the file and lines selected
  const selectionChanged = useSelectionSource(pane.id, () => {
    const view = viewRef.current;
    // @call editor.read-selection Cite the selection by file and lines
    return view ? editorSelection(view.state, pathRef.current) : undefined;
  });

  // @unit editor.load-document Load the file, or restore its unsaved draft
  useEffect(() => {
    if (!path) {
      setDocument({ kind: "empty" });
      setDirty(false);
      return;
    }
    let cancelled = false;

    // @call editor.load-draft Restore the unsaved draft
    const draft = loadDraft(pane.id, path);
    if (draft) {
      setDocument({ kind: "ready", text: draft.content });
      setDirty(draft.dirty);
      return;
    }

    setDocument({ kind: "loading" });
    // @call editor.read-file Read the file from the workspace
    readFile(path, workspaceId)
      .then((text) => {
        if (!cancelled) {
          setDocument({ kind: "ready", text });
          setDirty(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setDocument({ kind: "error", message: errorMessage(err) });
          setDirty(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, pane.id, workspaceId]);

  // @unit editor.mount-codemirror Mount CodeMirror with line numbers, folding, indent guides and key bindings
  useEffect(() => {
    if (!hostRef.current) return undefined;
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: "",
        extensions: [
          // Vim goes first so its keys outrank the default keymaps.
          vimComp.current.of(configRef.current.vim === false ? [] : vim()),
          EditorView.domEventHandlers({
            focus: () => {
              // @call editor.apply-yank-on-focus Apply the pane's clipboard choice on focus
              applyYankOnFocus(configRef.current);
            },
          }),
          minimalSetup,
          lineNumbers(),
          foldGutter(),
          keymap.of(foldKeymap),
          // @call editor.find-in-file Find and replace in the open file with Ctrl/Cmd+F
          search({ top: true, createPanel: createFindPanel }),
          highlightSelectionMatches(),
          // Highest, so Ctrl+F finds in the file instead of paging down in vim.
          Prec.highest(keymap.of(searchKeymap)),
          indentationMarkers({
            highlightActiveBlock: true,
            colors: {
              light: INDENT_GUIDE,
              dark: INDENT_GUIDE,
              activeLight: INDENT_GUIDE_ACTIVE,
              activeDark: INDENT_GUIDE_ACTIVE,
            },
          }),
          editorBaseTheme(),
          syntaxHighlighting(syntaxStyle),
          languageComp.current.of([]),
          wrapComp.current.of(configRef.current.wrap === true ? EditorView.lineWrapping : []),
          restoredLineExtension(),
          // @call editor.link-click-extension Follow links with Ctrl/Cmd+click
          linkClickExtension({
            paneType: pane.type,
            sourcePath: () => pathRef.current,
            sourcePaneId: () => pane.id,
          }),
          // @call editor.save-file Save with Ctrl/Cmd+S
          keymap.of([
            {
              key: "Mod-s",
              run: () => {
                saveRef.current().catch((err: unknown) => setSaveProblem(errorMessage(err)));
                return true;
              },
            },
          ]),
          EditorView.updateListener.of((update) => {
            // @call editor.marks-dirty Show the unsaved dot after an edit
            if (marksDirty(update)) {
              setDirty(true);
              setSaveProblem(null);
            }
            // NOTE: Loading a file moves the cursor to the top, which is not where the user is.
            const loading = update.transactions.some((tr) => tr.annotation(LOAD_ANNOTATION));
            if (update.selectionSet) selectionChanged();
            if (loading || !(update.selectionSet || update.docChanged)) return;
            const file = pathRef.current;
            if (file === null) return;
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            // @call ui.set-pane-view Record where the cursor is
            setPaneView(pane.id, { path: file, line: line.number, col: head - line.from + 1 });
          }),
        ],
      }),
    });
    viewRef.current = view;
    // @call editor.ex-command Let :w, :q, :wq and :x act on this pane
    registerVimExHandlers(view, {
      save: () => saveRef.current(),
      dirty: () => dirtyRef.current,
      refuse: (message) => setSaveProblem(message),
      close: () => closePanes([pane.id]),
    });
    return () => {
      const current = viewRef.current;
      if (current) {
        // @call editor.save-draft Keep unsaved edits when the pane unmounts
        saveDraft(pane.id, {
          path: pathRef.current,
          content: current.state.doc.toString(),
          dirty: dirtyRef.current,
        });
      }
      view.destroy();
      viewRef.current = null;
    };
  }, [pane.id, pane.type, selectionChanged]);

  // @unit editor.show-document Show the loaded text in CodeMirror without marking it dirty
  useEffect(() => {
    const view = viewRef.current;
    if (!view || document.kind !== "ready") return;
    setSaveProblem(null);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: document.text },
      // NOTE: Opening a file is not an edit, so it must not raise the dirty flag.
      annotations: LOAD_ANNOTATION.of(true),
    });
    // NOTE: A file just opened has its cursor at the top, which is where it is. Say so, so the pane
    // view never describes the file that was open before and a stop here has a place to restore.
    if (pathRef.current !== null && cursorRef.current?.path !== pathRef.current) {
      // @call ui.set-pane-view Record where the cursor is in the file just opened
      setPaneView(pane.id, { path: pathRef.current, line: 1, col: 1 });
    }
  }, [document, pane.id]);

  // @unit editor.jump-to-line Jump to the configured line and column
  useEffect(() => {
    const view = viewRef.current;
    if (!view || document.kind !== "ready" || configuredLine === null) return;
    const target = Math.max(1, Math.min(Math.floor(configuredLine), view.state.doc.lines));
    if (target < 1) return;
    const line = view.state.doc.line(target);
    const offset =
      configuredCol === null
        ? 0
        : Math.max(0, Math.min(Math.floor(configuredCol) - 1, line.length));
    view.dispatch({ selection: { anchor: line.from + offset }, scrollIntoView: true });
    view.focus();
  }, [configuredLine, configuredCol, document]);

  // @unit editor.restore-view Put the cursor back where the pane view says it was
  // A restore (its stamp changed) moves the cursor, scrolls to it and focuses the
  // editor. A remembered cursor for this same file is put back when the file loads,
  // unless the pane was opened at an explicit line. A view of another file is ignored.
  useEffect(() => {
    const view = viewRef.current;
    const stored = cursorRef.current;
    if (!view || document.kind !== "ready" || stored === null || stored.path !== path) return;
    const restored = restoredAt !== undefined && restoredAt !== appliedRestore.current;
    if (!restored && configuredLine !== null) return;
    const line = view.state.doc.line(Math.min(stored.line, view.state.doc.lines));
    const head = line.from + Math.min(stored.col - 1, line.length);
    view.dispatch({
      selection: { anchor: head },
      effects: EditorView.scrollIntoView(head, { y: "center" }),
    });
    if (restored) {
      appliedRestore.current = restoredAt;
      view.focus();
    }
  }, [document, restoredAt, path, configuredLine]);

  // @unit editor.flash-restored-line Mark the restored line while the restore is fresh
  useEffect(() => {
    const view = viewRef.current;
    if (!view || document.kind !== "ready") return;
    if (flashing) {
      // @call editor.mark-restored-line Mark the cursor's line
      markRestoredLine(view);
    } else {
      // @call editor.clear-restored-line Take the mark off the line
      clearRestoredLine(view);
    }
  }, [flashing, document]);

  // @unit editor.apply-language Highlight syntax for the file type
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    // @call ui.load-language Load the grammar for the file
    const pending = loadLanguage(path);
    if (!pending) {
      view.dispatch({ effects: languageComp.current.reconfigure([]) });
      return;
    }
    let cancelled = false;
    pending.then((language) => {
      // NOTE: Ignore loads that lose the race with a later file or an unmounted pane.
      if (cancelled || viewRef.current !== view) return;
      view.dispatch({ effects: languageComp.current.reconfigure(language) });
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  // @unit editor.apply-wrap Wrap long lines when the pane config asks for it
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: wrapComp.current.reconfigure(wrap ? EditorView.lineWrapping : []),
    });
  }, [wrap]);

  // @unit editor.apply-vim Edit with vim keys when the pane config allows it
  useEffect(() => {
    viewRef.current?.dispatch({ effects: vimComp.current.reconfigure(vimOn ? vim() : []) });
  }, [vimOn]);

  // @unit editor.apply-yank-target Follow the pane's clipboard choice while it has focus
  // Vim's mappings are global, so a pane that already has focus re-applies its choice at once.
  useEffect(() => {
    if (!viewRef.current?.hasFocus) return;
    // @call editor.copy-yank Copy yanks to the clipboard or keep them in vim's registers
    setYankTarget(yankTarget);
  }, [yankTarget]);

  // @unit editor.apply-disk-text Replace the text with what is on disk, keeping the cursor
  const applyDiskText = (text: string): void => {
    const view = viewRef.current;
    if (!view) return;
    const head = Math.min(view.state.selection.main.head, text.length);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: head },
      annotations: LOAD_ANNOTATION.of(true),
    });
    setDirty(false);
    setChangedOnDisk(false);
    setSaveProblem(null);
    // @call editor.drop-draft Drop the draft the disk text replaced
    dropDraft(pane.id);
  };

  // @unit editor.on-disk-change Reload, or flag a conflict, when the file changes on disk
  const onDiskChange = (apply: "decide" | "force"): void => {
    if (path === null) return;
    // @call editor.read-file Read the file from the workspace
    readFile(path, workspaceId)
      .then((disk) => {
        const view = viewRef.current;
        if (!view || pathRef.current !== path) return;
        const action =
          apply === "force"
            ? "reload"
            : // @call editor.decide-disk-change Decide what the change means
              decideDiskChange({
                disk,
                current: view.state.doc.toString(),
                dirty: dirtyRef.current,
              });
        // @call editor.apply-disk-text Take the disk text
        if (action === "reload") applyDiskText(disk);
        else setChangedOnDisk(action === "conflict");
      })
      .catch((err: unknown) => setSaveProblem(errorMessage(err)));
  };
  // @call ui.use-file-watch Reload when the file changes on disk
  useFileWatch(pane, path, () => onDiskChange("decide"));

  // @unit editor.save-file Save the file to disk and clear the draft
  const doSave = (): Promise<boolean> => {
    const view = viewRef.current;
    if (!view || !path) return Promise.resolve(false);
    // @call editor.write-file Write the file to the workspace
    return writeFile(path, view.state.doc.toString(), workspaceId)
      .then(() => {
        setDirty(false);
        setSaveProblem(null);
        setChangedOnDisk(false);
        // @call editor.drop-draft Drop the draft once saved
        dropDraft(pane.id);
        return true;
      })
      .catch((err) => {
        setSaveProblem(errorMessage(err));
        return false;
      });
  };
  saveRef.current = doSave;
  usePaneHandlers(pane.id, { save: doSave });

  // @unit editor.submit-path Open the typed path in this pane
  const submitPath = (): void => {
    const next = pathInput.trim();
    if (next) {
      // @call server.app-update-pane Point the pane at the file
      trpcSend("pane.update", {
        paneId: pane.id,
        config: { path: next } satisfies EditorPaneConfig,
      });
    }
  };

  return (
    <EditorPaneView
      path={path}
      document={document}
      saveProblem={saveProblem}
      changedOnDisk={changedOnDisk}
      onReload={() => onDiskChange("force")}
      onOverwrite={doSave}
      pathInput={pathInput}
      onPathInput={setPathInput}
      onOpen={submitPath}
      hostRef={hostRef}
    />
  );
}

export interface EditorPaneViewProps {
  path: string | null;
  document: EditorDocument;
  saveProblem: string | null;
  /** The file changed on disk while the pane holds unsaved edits. */
  changedOnDisk: boolean;
  onReload: () => void;
  onOverwrite: () => void;
  pathInput: string;
  onPathInput: (value: string) => void;
  onOpen: () => void;
  hostRef?: React.Ref<HTMLDivElement>;
}

// @unit editor.editor-pane-view Render the editor pane body around the CodeMirror host
export function EditorPaneView({
  path,
  document,
  saveProblem,
  changedOnDisk,
  onReload,
  onOverwrite,
  pathInput,
  onPathInput,
  onOpen,
  hostRef,
}: EditorPaneViewProps): ReactElement {
  return (
    <Card>
      <CardBody>
        {!path && (
          <FilePathForm
            value={pathInput}
            onChange={onPathInput}
            onSubmit={onOpen}
            placeholder="/absolute/path/to/file.ts"
          />
        )}
        {path && <EditorBodyStatus document={document} />}
        {path && changedOnDisk && (
          <div data-pane-ade-slot="changed-on-disk" role="alert">
            <span>This file changed on disk.</span>
            <Button variant="ghost" size="xs" onClick={onReload}>
              Reload
            </Button>
            <Button variant="ghost" size="xs" onClick={onOverwrite}>
              Overwrite
            </Button>
          </div>
        )}
        {path && saveProblem && (
          <p data-pane-ade-slot="error-message" role="alert">
            {saveProblem}
          </p>
        )}
        <div data-pane-ade-slot="editor-host" data-hidden={!path} ref={hostRef} />
      </CardBody>
    </Card>
  );
}

interface EditorBodyStatusProps {
  document: EditorDocument;
}

/** NOTE: The read state above the host; the host itself stays mounted for CodeMirror. */
function EditorBodyStatus({ document }: EditorBodyStatusProps) {
  if (document.kind === "loading") {
    return <p data-pane-ade-slot="editor-loading">loading…</p>;
  }
  if (document.kind === "error") {
    return (
      <p data-pane-ade-slot="error-message" role="alert">
        {document.message}
      </p>
    );
  }
  return null;
}
