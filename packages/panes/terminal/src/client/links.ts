import { parseExternalUrl } from "@pane-ade/sdk";
import type { Link } from "@pane-ade/ui";
import type { ILink, ILinkHandler, ILinkProvider, Terminal } from "@xterm/xterm";

interface TerminalLinkOptions {
  find: (text: string) => Link[];
  /** Activate the link an OSC 8 click landed on; the gesture check belongs to the caller. */
  activate: (link: Link, event: MouseEvent) => void;
  hover?: (url: string | null) => void;
}

interface TerminalLinkProviderOptions {
  find: (text: string) => Link[];
  /** Activate a link a click landed on; the gesture check belongs to the caller. */
  activate: (link: Link, event: MouseEvent) => void;
}

const MAX_WRAPPED_LINES = 8;

interface WrappedBlock {
  text: string;
  start: number;
  cols: number;
}

function readWrappedBlock(term: Terminal, bufferLineNumber: number): WrappedBlock | null {
  const buffer = term.buffer.active;
  const cols = term.cols;
  if (cols <= 0) return null;

  let start = bufferLineNumber - 1;
  let back = 0;
  while (start > 0 && back < MAX_WRAPPED_LINES && buffer.getLine(start)?.isWrapped) {
    start--;
    back++;
  }

  const parts: string[] = [];
  let index = start;
  while (index < buffer.length && index - start < MAX_WRAPPED_LINES) {
    const line = buffer.getLine(index);
    if (!line) break;
    if (index > start && !line.isWrapped) break;
    parts.push(line.translateToString(false));
    index++;
  }
  return { text: parts.join(""), start, cols };
}

function spanRange(
  block: WrappedBlock,
  span: { start: number; end: number },
  requested: number,
): ILink["range"] | null {
  const startLine = block.start + Math.floor(span.start / block.cols);
  const endLine = block.start + Math.floor((span.end - 1) / block.cols);
  if (requested < startLine || requested > endLine) return null;
  return {
    start: { x: (span.start % block.cols) + 1, y: startLine + 1 },
    end: { x: ((span.end - 1) % block.cols) + 1, y: endLine + 1 },
  };
}

// @unit terminal.link-handler Activate OSC 8 hyperlinks through the link patterns
// Replaces xterm's confirm-and-window.open default. The hyperlink's target is
// looked up as a pattern link, so a click does what `links.patterns` says and
// nothing when no pattern lists the pane; the click itself is the caller's to gate.
export function createLinkHandler(options: TerminalLinkOptions): ILinkHandler {
  return {
    activate(event, text) {
      // @call ui.find-links-configured Find the pattern link the hyperlink's target is
      const link = options.find(text).find((found) => found.from === 0);
      if (link) options.activate(link, event);
    },
    hover(_event, text) {
      const url = parseExternalUrl(text);
      if (url !== null) options.hover?.(url);
    },
    leave() {
      options.hover?.(null);
    },
  };
}

// @unit terminal.link-provider Detect URLs, file paths and configured patterns in terminal output
// Reads whole wrapped-line blocks so a link that wraps still resolves
// to one link, and caps the block size so a huge paste cannot stall hovering.
// What counts as a link, and what a click does, is the kernel link model.
export function createLinkProvider(
  term: Terminal,
  options: TerminalLinkProviderOptions,
): ILinkProvider {
  return {
    provideLinks(bufferLineNumber, callback) {
      const block = readWrappedBlock(term, bufferLineNumber);
      if (!block) {
        callback(undefined);
        return;
      }

      const requested = bufferLineNumber - 1;
      const links: ILink[] = [];
      // @call ui.find-links-configured Find the URLs, paths and patterns in the output
      for (const found of options.find(block.text)) {
        const range = spanRange(block, { start: found.from, end: found.to }, requested);
        if (!range) continue;
        links.push({
          range,
          text: found.text,
          activate: (event) => {
            // @call ui.activate-link Open the link
            options.activate(found, event);
          },
        });
      }

      callback(links.length > 0 ? links : undefined);
    },
  };
}
