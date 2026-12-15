import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { MobileChip } from "./MobileChip.tsx";

afterEach(cleanup);

const noop = () => {};

describe("MobileChip", () => {
  test("shows the title, the label and the detail as three lines in that order", () => {
    render(
      <MobileChip
        title="Fix the parser"
        label="Claude Agent"
        detail="Run bun test"
        state="working"
        active={false}
        onShow={noop}
      />,
    );
    const chip = screen.getByRole("button", { name: "Fix the parser: working" });
    expect(chip.textContent).toBe("Fix the parserClaude AgentRun bun test");
    expect(screen.getByText("Fix the parser")).toBeTruthy();
    expect(screen.getByText("Claude Agent")).toBeTruthy();
    expect(screen.getByText("Run bun test")).toBeTruthy();
  });

  test("leaves out a line it has no text for", () => {
    render(<MobileChip title="todo-fix" label="" state="working" active onShow={noop} />);
    expect(screen.getByRole("button").textContent).toBe("todo-fix");
  });
});
