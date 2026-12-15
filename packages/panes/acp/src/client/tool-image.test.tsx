import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { workbench } from "@pane-ade/ui";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AgentLinkContext } from "./link-context.ts";
import { ToolImage } from "./ToolImage.tsx";

afterEach(cleanup);

const image = { mimeType: "image/png", data: "AAAA" } as const;
const origin = { paneId: "p1", workspaceId: "w1" };

describe("ToolImage", () => {
  test("with the file it read, a click opens that file in the viewer as a tab", () => {
    const opened: unknown[] = [];
    const spy = spyOn(workbench, "open").mockImplementation((request) => {
      opened.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    });
    render(
      <AgentLinkContext value={origin}>
        <ToolImage image={image} label="Read shot.png" path="/a/shot.png" />
      </AgentLinkContext>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open Read shot.png to zoom" }));
    expect(opened).toEqual([
      {
        target: { kind: "file", path: "/a/shot.png" },
        from: { paneId: "p1", workspaceId: "w1" },
        placement: "tab",
      },
    ]);
    spy.mockRestore();
  });

  test("without a path it is a plain image", () => {
    render(
      <AgentLinkContext value={origin}>
        <ToolImage image={image} label="Read shot.png" />
      </AgentLinkContext>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("img", { name: "Read shot.png" })).toBeTruthy();
  });
});
