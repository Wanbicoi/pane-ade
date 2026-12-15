import { afterEach, describe, expect, test } from "bun:test";
import { selectedRangeIn } from "@pane-ade/ui";
import { transcriptSelection } from "./transcript-selection.ts";

afterEach(() => {
  document.body.innerHTML = "";
  document.getSelection()?.removeAllRanges();
});

function transcript() {
  document.body.innerHTML = `
    <div id="log">
      <div data-entry-id="m1"><p id="ask">please fix the test</p></div>
      <ul><li data-entry-id="t1"><span>Read a.test.ts</span></li></ul>
      <div data-entry-id="m2"><p id="reply">fixed it</p></div>
    </div>`;
  const log = document.getElementById("log");
  const ask = document.getElementById("ask")?.firstChild;
  const reply = document.getElementById("reply")?.firstChild;
  if (!log || !ask || !reply) throw new Error("fixture did not render");
  return { log, ask, reply };
}

function select(start: Node, startOffset: number, end: Node, endOffset: number): void {
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
}

/** The browser's selection inside the log, as the transcript's reader gets it. */
function inside(log: Element) {
  const selected = selectedRangeIn(log);
  if (!selected) throw new Error("nothing selected");
  return selected;
}

describe("transcript selection", () => {
  test("cites the chat and every message and tool call the selection covers", () => {
    const { log, ask, reply } = transcript();
    select(ask, 7, reply, 5);
    expect(transcriptSelection(log, inside(log), { paneId: "p1", title: "fixer" })).toMatchObject({
      cite: 'agent chat "fixer" (pane p1), entries m1 to m2',
      data: { chatPaneId: "p1", entryIds: ["m1", "t1", "m2"] },
    });
  });

  test("a selection inside one message names that message", () => {
    const { log, ask } = transcript();
    select(ask, 0, ask, 6);
    expect(transcriptSelection(log, inside(log), { paneId: "p1", title: "fixer" })).toEqual({
      text: "please",
      cite: 'agent chat "fixer" (pane p1), entry m1',
      data: { chatPaneId: "p1", entryIds: ["m1"] },
    });
  });
});
