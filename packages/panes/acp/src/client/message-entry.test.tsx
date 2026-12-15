import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import type { AcpEntry } from "../shared/index.ts";
import { MessageEntry } from "./MessageEntry.tsx";

afterEach(cleanup);

const typed: Extract<AcpEntry, { kind: "message" }> = {
  kind: "message",
  id: "user-1",
  role: "user",
  text: "keep **these** asterisks",
};

describe("a message the user sent", () => {
  test("stays plain text, so stray asterisks are not formatted", () => {
    render(<MessageEntry entry={typed} />);
    expect(screen.getByText(typed.text).textContent).toBe(typed.text);
  });
});
