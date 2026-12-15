import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { SearchPreview } from "./SearchPreview.tsx";

afterEach(() => cleanup());

function target(key: string, respond: () => Promise<string>, line?: number) {
  const loads: string[] = [];
  return {
    loads,
    value: {
      key,
      ...(line === undefined ? {} : { line }),
      load: () => {
        loads.push(key);
        return respond();
      },
    },
  };
}

const FILE = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n");

function isMarked(text: string): boolean {
  return screen.getByText(text).parentElement?.getAttribute("aria-current") === "location";
}

describe("the search preview", () => {
  test("shows the file around the matched line and marks it", async () => {
    render(<SearchPreview target={target("/r/a.ts", async () => FILE, 50).value} />);

    expect(await screen.findByText("line 90")).toBeTruthy();
    expect(screen.queryByText("line 91")).toBeNull();
    expect(screen.queryByText("line 37")).toBeNull();
    expect(screen.getByText("line 38")).toBeTruthy();
    expect(isMarked("line 50")).toBe(true);
    expect(isMarked("line 49")).toBe(false);
  });

  test("shows the head of a file with no line, and re-slices without refetching", async () => {
    const first = target("/r/a.ts", async () => FILE);
    const second = target("/r/a.ts", async () => FILE, 70);
    const { rerender } = render(<SearchPreview target={first.value} />);

    expect(await screen.findByText("line 1")).toBeTruthy();
    expect(isMarked("line 1")).toBe(false);

    rerender(<SearchPreview target={second.value} />);
    expect(isMarked("line 70")).toBe(true);
    expect(first.loads).toHaveLength(1);
    expect(second.loads).toHaveLength(0);
  });

  test("says so for a binary file", async () => {
    render(<SearchPreview target={target("/r/b.bin", async () => "\0\0\0").value} />);

    expect(await screen.findByText("binary file")).toBeTruthy();
  });

  test("says so when the read fails", async () => {
    render(
      <SearchPreview target={target("/r/missing", () => Promise.reject(new Error("404"))).value} />,
    );

    expect(await screen.findByText("preview unavailable")).toBeTruthy();
  });

  test("colours the lines by the file's syntax once its grammar loads", async () => {
    const { value } = target("/r/a.ts", async () => "const a = 1;");
    const { container } = render(<SearchPreview target={{ ...value, path: "/r/a.ts" }} />);

    expect(await screen.findByText("const a = 1;")).toBeTruthy();
    await waitFor(() => {
      const keyword = container.querySelector('[data-token="keyword"]');
      expect(keyword?.textContent).toBe("const");
    });
    expect(container.querySelector('[data-token="number"]')?.textContent).toBe("1");
  });

  test("keeps plain text for a file with no grammar", async () => {
    const { value } = target("/r/a.zzz", async () => "const a = 1;");
    const { container } = render(<SearchPreview target={{ ...value, path: "/r/a.zzz" }} />);

    expect(await screen.findByText("const a = 1;")).toBeTruthy();
    expect(container.querySelector("[data-token]")).toBeNull();
  });

  test("says there is no preview for a result with nothing to show", () => {
    render(<SearchPreview target={undefined} />);

    expect(screen.getByText("no preview")).toBeTruthy();
  });
});
