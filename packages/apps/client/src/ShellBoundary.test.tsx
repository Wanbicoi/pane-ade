import { describe, expect, test } from "bun:test";
import { ErrorBoundary } from "@pane-ade/ui/host";
import { renderToStaticMarkup } from "react-dom/server";
import { ShellBoundary } from "./ShellBoundary.tsx";

describe("shell fallback", () => {
  test("renders a full-page pane-ade failure with a reload action", () => {
    const element = ShellBoundary({ children: null });
    expect(element.type).toBe(ErrorBoundary);
    const boundary = new ErrorBoundary(element.props);
    boundary.state = { error: new Error("boom") };

    const html = renderToStaticMarkup(boundary.render() as React.ReactElement);

    expect(html).toContain("pane-ade failed to render");
    expect(html).toContain("boom");
    expect(html).toContain("reload app");
    expect(html).not.toContain("reload pane");
  });
});
