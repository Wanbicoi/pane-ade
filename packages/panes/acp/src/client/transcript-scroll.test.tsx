import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import type { ClientRuntime } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, fireEvent, render as renderBare, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import type { AcpEntry } from "../shared/index.ts";
import { forgetScroll, recallScroll } from "./scroll-memory.ts";
import { followSend } from "./send-follow.ts";
import { Transcript } from "./Transcript.tsx";

// Agent text looks up the link patterns in the client's config.
let runtime: ClientRuntime;
beforeAll(() => {
  runtime = createTestRuntime([]);
});

function InClient({ children }: { children: ReactNode }) {
  return <ClientProvider runtime={runtime}>{children}</ClientProvider>;
}

/** The transcript reports its selection to the runtime, so it renders inside one. */
const render = (ui: ReactElement) => renderBare(ui, { wrapper: InClient });

afterEach(() => {
  cleanup();
  forgetScroll(new Set());
});

const entries: AcpEntry[] = [
  { kind: "message", id: "m1", role: "user", text: "first" },
  { kind: "message", id: "m2", role: "agent", text: "second" },
];

function transcript(paneId: string) {
  return (
    <Transcript
      paneId={paneId}
      entries={entries}
      working={false}
      onAnswer={() => {}}
      onReplyQuestion={() => {}}
      onOpenSubagent={() => {}}
    />
  );
}

// A layout engine measures the box; the test says how tall the conversation is.
function readAt(top: number): HTMLElement {
  const log = screen.getByRole("log");
  Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1000 });
  Object.defineProperty(log, "clientHeight", { configurable: true, value: 200 });
  // The reader's scroll comes from a wheel, in the direction it moves.
  fireEvent.wheel(log, { deltaY: top < log.scrollTop ? -120 : 120 });
  log.scrollTop = top;
  fireEvent.scroll(log);
  return log;
}

describe("the transcript's reading position", () => {
  test("coming back to a conversation the reader scrolled up in restores the spot", () => {
    const first = render(transcript("p1"));
    readAt(800);
    readAt(300);
    first.unmount();

    render(transcript("p1"));

    expect(screen.getByRole("log").scrollTop).toBe(300);
    expect(screen.getByRole("button", { name: "Scroll to bottom" })).toBeDefined();
  });

  test("a reader who was at the end stays following it", () => {
    const first = render(transcript("p1"));
    readAt(800);
    first.unmount();

    render(transcript("p1"));

    expect(screen.queryByRole("button", { name: "Scroll to bottom" })).toBeNull();
  });

  test("another pane's conversation has its own spot", () => {
    const first = render(transcript("p1"));
    readAt(800);
    readAt(300);
    first.unmount();

    render(transcript("p2"));

    expect(screen.getByRole("log").scrollTop).toBe(0);
    expect(screen.queryByRole("button", { name: "Scroll to bottom" })).toBeNull();
  });

  // The reader scrolled up, left, and a message was sent while the conversation was not shown.
  function sentWhileHidden(paneId: string): void {
    const first = render(transcript(paneId));
    readAt(800);
    readAt(300);
    first.unmount();
    followSend(paneId);
  }

  test("a message sent to a conversation that is not shown opens at its end", () => {
    sentWhileHidden("p1");

    render(transcript("p1"));

    expect(screen.queryByRole("button", { name: "Scroll to bottom" })).toBeNull();
  });

  test("a closed pane's spot is forgotten", () => {
    const first = render(transcript("p1"));
    readAt(800);
    readAt(300);
    first.unmount();

    forgetScroll(new Set(["p2"]));

    expect(recallScroll("p1")).toBeUndefined();
  });
});
