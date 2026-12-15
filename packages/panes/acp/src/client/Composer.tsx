import { Button, Icon, notify, reportError } from "@pane-ade/ui";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AcpCommand, AcpImage } from "../shared/index.ts";
import { CommandMenu } from "./CommandMenu.tsx";
import { matchingCommands } from "./command-menu.ts";
import { ImageChips } from "./ImageChips.tsx";
import { readPastedImages } from "./image.ts";
import { type Mention, typedMentionStart, usedMentions } from "./mention.ts";
import { type AcpDraft, EMPTY_DRAFT, useAcpState } from "./state.ts";

interface Props {
  /** The pane this message box belongs to: its unsent message is kept under this id. */
  paneId: string;
  /** True while a turn runs: a stop button joins send, and a message sent now is queued. */
  busy: boolean;
  /** False while there is no session to talk to. */
  disabled: boolean;
  /** True when the agent takes images: only then does a pasted image attach. */
  canImage: boolean;
  /** The message box, so the pane can send typing to it. */
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** What the agent offers, for the menu a `/` opens. */
  commands: readonly AcpCommand[];
  /** Ask the user for a file; null when they give up. Called when an `@` starts a word. */
  onPickFile(): Promise<Mention | null>;
  /** `mentions` are the absolute paths of the files the text still names. */
  onSend(text: string, mentions: string[], images: AcpImage[]): void;
  onCancel(): void;
  /** The session's config row (usage and option pickers): the composer's second line, before stop and send. */
  footer?: ReactNode;
}

const MAX_HEIGHT = 200;

// @unit acp.composer Write a prompt and send it, or stop the running turn
// While a turn runs Enter queues the message instead (the session sends it when the turn
// ends) and stop sits beside the button. Enter sends and Shift+Enter starts a new line (on a touch screen Enter starts the line); the box wraps long lines and grows with
// the text up to a ceiling. The draft is kept while a turn runs, so the next prompt can be written
// meanwhile, and cleared only once it is sent. The pane's store holds it (text, attached
// files and images), so it also survives the pane being hidden while focus is elsewhere. A draft that is a lone `/word` opens the
// agent's commands: arrows move, Enter or Tab completes, Escape closes. An `@` that starts
// a word asks for a file and writes its name into the text; the file travels with the prompt.
// An image pasted into the box waits as a thumbnail above it and travels with the prompt, when
// the agent takes images; a message may be images alone.
export function Composer({
  paneId,
  busy,
  disabled,
  canImage,
  commands,
  inputRef: input,
  onPickFile,
  onSend,
  onCancel,
  footer,
}: Props): ReactElement {
  const {
    text: draft,
    mentions,
    images,
  } = useAcpState((state) => state.drafts[paneId]) ?? EMPTY_DRAFT;
  const change = (patch: (now: AcpDraft) => Partial<AcpDraft>): void => {
    const now = useAcpState.getState().drafts[paneId] ?? EMPTY_DRAFT;
    useAcpState.getState().setDraft(paneId, { ...now, ...patch(now) });
  };
  // NOTE: What is attached now and the paste being read, so two quick pastes cannot pass the cap together.
  const held = useRef<AcpImage[]>(images);
  const reading = useRef<Promise<void>>(Promise.resolve());
  const keep = (next: AcpImage[]): void => {
    held.current = next;
    change(() => ({ images: next }));
  };
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  // @call acp.matching-commands Find the commands the draft could mean
  const matches = dismissed ? [] : matchingCommands(draft, commands);
  const open = matches.length > 0;
  const current = Math.min(active, matches.length - 1);

  // @unit acp.attach-file Replace the typed @ with the name of the file the user picks
  // The picker is the shell's own file search. Giving up leaves the @ as the text it was.
  // The picker takes the keyboard, so the box takes it back whether or not a file came out.
  const attach = async (): Promise<void> => {
    try {
      // @call acp.pick-mention Ask the user for a file
      const picked = await onPickFile();
      if (!picked) return;
      change((now) => ({
        mentions: [...now.mentions, picked],
        text: `${now.text.endsWith("@") ? now.text.slice(0, -1) : now.text}@${picked.label} `,
      }));
    } finally {
      input.current?.focus();
    }
  };
  const edit = (text: string): void => {
    const startsMention = typedMentionStart(draft, text);
    change(() => ({ text }));
    setActive(0);
    setDismissed(false);
    if (startsMention) void attach();
  };
  const complete = (command: AcpCommand): void => edit(`/${command.name} `);

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    const text = draft.trim();
    if (disabled || (text === "" && images.length === 0)) return;
    // @call acp.used-mentions Keep the files the text still names
    onSend(text, usedMentions(text, mentions), images);
    held.current = [];
    useAcpState.getState().setDraft(paneId, EMPTY_DRAFT);
  };
  const paste = (event: ClipboardEvent): void => {
    if (!canImage) return;
    const files = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"));
    if (files.length === 0) return;
    if (event.clipboardData.getData("text/plain") === "") event.preventDefault();
    // @call acp.paste-image Read the pasted images into what a prompt carries
    reading.current = reading.current
      .then(() => readPastedImages(files, held.current.length))
      .then(({ images: added, refused }) => {
        if (added.length > 0) keep([...held.current, ...added]);
        for (const reason of refused) notify({ severity: "warning", message: reason });
      })
      .catch((error: unknown) => {
        reportError(error, { source: "acp.paste-image" });
      });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the draft is what changes the height
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, MAX_HEIGHT)}px`;
  }, [draft, input]);
  const onKeyDown = (event: KeyboardEvent): void => {
    // A touch-only device has no Shift on its keyboard: there Enter starts a new line and the
    // send button sends. A hardware keyboard or a mouse (any fine pointer) keeps Enter as send.
    const touch =
      window.matchMedia?.("(any-pointer: coarse) and (not (any-pointer: fine))").matches === true;
    if (
      event.key === "Enter" &&
      !touch &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      !open
    ) {
      submit(event);
      return;
    }
    if (!open) return;
    const pick = matches[current];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + matches.length) % matches.length);
    } else if ((event.key === "Enter" || event.key === "Tab") && pick) {
      event.preventDefault();
      complete(pick);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDismissed(true);
    }
  };
  return (
    <form data-pane-ade-slot="acp-composer" onSubmit={submit}>
      {images.length > 0 && (
        // @call acp.image-chips Show the images waiting to be sent
        <ImageChips
          images={images}
          onRemove={(index) => keep(held.current.filter((_, at) => at !== index))}
        />
      )}
      {open && <CommandMenu commands={matches} active={current} onPick={complete} />}
      <textarea
        ref={input}
        data-pane-ade-slot="input"
        rows={1}
        style={{ resize: "none", overflowY: "auto" }}
        // NOTE: The box has its own menus for / and @; the browser's history dropdown only gets in the way.
        autoComplete="off"
        aria-label="Message the agent"
        placeholder="Ask your agent"
        value={draft}
        disabled={disabled}
        onChange={(event) => edit(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={paste}
      />
      <div data-pane-ade-slot="acp-composer-bar">
        {footer}
        {busy && (
          <Button type="button" variant="outline" aria-label="stop" onClick={onCancel}>
            <Icon name="square" />
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          aria-label={busy ? "queue" : "send"}
          disabled={disabled || (draft.trim() === "" && images.length === 0)}
        >
          <Icon name="send" />
        </Button>
      </div>
    </form>
  );
}
