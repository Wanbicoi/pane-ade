import { describe, expect, test } from "bun:test";
import type { Link } from "@pane-ade/ui";
import type { ILink, Terminal } from "@xterm/xterm";
import { createLinkHandler, createLinkProvider } from "./links.ts";

function fakeTerminal(lines: readonly string[], wrapped: readonly boolean[], cols = 20): Terminal {
  return {
    cols,
    buffer: {
      active: {
        length: lines.length,
        getLine(index: number) {
          const text = lines[index];
          if (text === undefined) return undefined;
          return {
            isWrapped: wrapped[index] === true,
            translateToString: (trimRight?: boolean) =>
              trimRight === true ? text.trimEnd() : text.padEnd(cols),
          };
        },
      },
    },
  } as unknown as Terminal;
}

/** Stands in for the kernel link model: every non-space run starting with http or src/. */
function findRuns(text: string): Link[] {
  return [...text.matchAll(/(?:https?:\/\/|src\/)\S*/g)].map((match) => ({
    from: match.index,
    to: match.index + match[0].length,
    text: match[0],
    command: "test.open",
    placement: "split",
    args: {},
  }));
}

function provide(
  term: Terminal,
  line: number,
  activate: (link: Link) => void = () => {},
): ILink[] | undefined {
  let result: ILink[] | undefined;
  createLinkProvider(term, { find: findRuns, activate }).provideLinks(line, (links) => {
    result = links;
  });
  return result;
}

const SPAN = { start: { x: 1, y: 1 }, end: { x: 2, y: 1 } };

describe("createLinkHandler", () => {
  test("hands an OSC 8 target to the caller as the pattern link that covers it", () => {
    const activated: string[] = [];
    const handler = createLinkHandler({
      find: findRuns,
      activate: (link) => activated.push(`${link.command}:${link.text}`),
    });
    handler.activate({} as MouseEvent, "https://example.com/a", SPAN);
    expect(activated).toEqual(["test.open:https://example.com/a"]);
  });

  test("passes the click event through so the caller can check the gesture", () => {
    const events: MouseEvent[] = [];
    const event = { ctrlKey: true } as MouseEvent;
    const handler = createLinkHandler({ find: findRuns, activate: (_link, e) => events.push(e) });
    handler.activate(event, "https://example.com/a", SPAN);
    expect(events).toEqual([event]);
  });

  test("does nothing when no pattern matches the target", () => {
    const activated: string[] = [];
    const handler = createLinkHandler({
      find: findRuns,
      activate: (link) => activated.push(link.text),
    });
    handler.activate({} as MouseEvent, "javascript:alert(1)", SPAN);
    handler.activate({} as MouseEvent, "file:///etc/passwd", SPAN);
    expect(activated).toEqual([]);
  });

  test("ignores a pattern link that does not start at the target's first character", () => {
    const activated: string[] = [];
    const handler = createLinkHandler({
      find: findRuns,
      activate: (link) => activated.push(link.text),
    });
    handler.activate({} as MouseEvent, "see https://example.com/a", SPAN);
    expect(activated).toEqual([]);
  });

  test("reports the hover target and clears it on leave", () => {
    const hovered: (string | null)[] = [];
    const handler = createLinkHandler({
      find: findRuns,
      activate: () => {},
      hover: (url) => hovered.push(url),
    });
    handler.hover?.({} as MouseEvent, "https://example.com/a", SPAN);
    handler.leave?.({} as MouseEvent, "", SPAN);
    expect(hovered).toEqual(["https://example.com/a", null]);
  });
});

describe("createLinkProvider", () => {
  test("finds a link on one line", () => {
    const text = "see https://example.com/a ok";
    const links = provide(fakeTerminal([text], [false], 80), 1);
    expect(links).toHaveLength(1);
    expect(links?.[0]?.text).toBe("https://example.com/a");
    expect(links?.[0]?.range).toEqual({
      start: { x: text.indexOf("https://") + 1, y: 1 },
      end: { x: text.indexOf("https://") + "https://example.com/a".length, y: 1 },
    });
  });

  test("joins wrapped lines into one link from either row", () => {
    const term = fakeTerminal(["https://ex", "ample.com/"], [false, true], 10);
    for (const line of [1, 2]) {
      const links = provide(term, line);
      expect(links).toHaveLength(1);
      expect(links?.[0]?.text).toBe("https://example.com/");
      expect(links?.[0]?.range).toEqual({ start: { x: 1, y: 1 }, end: { x: 10, y: 2 } });
    }
  });

  test("joins a path that wraps across lines", () => {
    const links = provide(fakeTerminal(["src/deep/fold", "er/file.ts:9"], [false, true], 13), 2);
    expect(links?.map((l) => l.text)).toEqual(["src/deep/folder/file.ts:9"]);
  });

  test("hands the clicked link back to the caller", () => {
    const activated: string[] = [];
    const links = provide(fakeTerminal(["at src/foo.ts:12:3 ok"], [false], 30), 1, (link) =>
      activated.push(link.text),
    );
    links?.[0]?.activate({} as MouseEvent, "src/foo.ts:12:3");
    expect(activated).toEqual(["src/foo.ts:12:3"]);
  });

  test("returns nothing for a line without links", () => {
    expect(provide(fakeTerminal(["no links here"], [false], 40), 1)).toBeUndefined();
  });
});
