import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Markdown } from "./Markdown.tsx";

afterEach(cleanup);

describe("Markdown frontmatter", () => {
  test("a leading frontmatter block shows as a code block above the body", () => {
    render(<Markdown content={"---\nname: pane-ade\ntitle: Demo\n---\n\n# Body\n"} path={null} />);
    const key = screen.getByText("name:");
    expect(screen.getByText("Demo")).toBeTruthy();
    const heading = screen.getByRole("heading", { name: "Body" });
    expect(key.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("a document without frontmatter shows no frontmatter block", () => {
    render(<Markdown content={"# Body\n\nText.\n"} path={null} />);
    expect(screen.queryByText(/name:/)).toBeNull();
  });

  test("a horizontal rule that is not at the top stays a rule, not frontmatter", () => {
    render(<Markdown content={"# Body\n\n---\n\nAfter\n"} path={null} />);
    expect(screen.getByRole("separator")).toBeTruthy();
    expect(screen.getByText("After")).toBeTruthy();
  });
});
