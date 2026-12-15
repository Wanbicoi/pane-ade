import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { ImagePane } from "./ImagePane.tsx";
import type { SourceSnapshot } from "./source.ts";
import { VideoPane } from "./VideoPane.tsx";

afterEach(() => {
  cleanup();
  mock.restore();
});

const ROOT = "/home/user/pane-ade";
const NOW = 1_700_000_000_000;

function pane(type: "image" | "video", path: string | null, id: string) {
  return {
    id,
    surfaceId: "w1",
    type,
    config: path ? { path } : {},
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function mockFetch(
  handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  return spyOn(globalThis, "fetch").mockImplementation(handler as typeof fetch);
}

function mount(
  node: ReactNode,
  commands: Record<string, (args?: Record<string, unknown>) => void> = {},
) {
  const trpc = fakeTrpc();
  const runtime = createTestRuntime([], { trpc: trpc.client, commands });
  seedClientState({
    workspaces: [
      {
        id: "w1",
        name: "pane-ade",
        host: "local",
        icon: "folder-open",
        path: ROOT,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    activeWorkspaceId: "w1",
  });
  return {
    trpc,
    user: userEvent.setup(),
    ...render(<ClientProvider runtime={runtime}>{node}</ClientProvider>),
  };
}

const READY: SourceSnapshot = {
  status: "ready",
  error: null,
  size: 48_213,
  mime: "image/png",
  url: "/api/media?path=%2Fwork%2Fshot.png",
};

describe("a media pane with a URL source", () => {
  test("shows the URL as given, under its name, with no probe", () => {
    const probe = mockFetch(() => new Promise<Response>(() => undefined));
    const urlPane = {
      ...pane("image", null, "image-url"),
      config: { url: "/api/user-panes/jira/http/attachment/9", name: "screen.png" },
    };
    mount(<ImagePane pane={urlPane} />);

    expect(screen.getByAltText("screen.png").getAttribute("src")).toBe(
      "/api/user-panes/jira/http/attachment/9",
    );
    expect(probe).not.toHaveBeenCalled();
  });

  test("a video URL plays in the native player", () => {
    mockFetch(() => new Promise<Response>(() => undefined));
    const urlPane = {
      ...pane("video", null, "video-url"),
      config: { url: "https://x.test/clip.mp4" },
    };
    const { container } = mount(<VideoPane pane={urlPane} />);

    expect(container.querySelector("video")?.getAttribute("src")).toBe("https://x.test/clip.mp4");
  });
});

describe("the image pane", () => {
  test("shows a loading state while the file is probed", () => {
    mockFetch(() => new Promise<Response>(() => undefined));
    mount(<ImagePane pane={pane("image", "/work/shot.png", "image-loading")} />);

    expect(screen.getByText("loading shot.png…")).toBeTruthy();
  });

  test("a missing file shows the probe error and retries", async () => {
    let calls = 0;
    mockFetch(() => {
      calls += 1;
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    const { user } = mount(<ImagePane pane={pane("image", "/work/missing.png", "image-error")} />);

    expect((await screen.findByRole("alert")).textContent).toContain("file not found");
    await user.click(screen.getByRole("button", { name: "retry" }));
    expect(calls).toBe(2);
  });

  test("a ready image is labelled and zooms with the keys", async () => {
    mockFetch(() =>
      Promise.resolve(
        new Response(null, {
          status: 200,
          headers: { "content-length": "48213", "content-type": "image/png" },
        }),
      ),
    );
    mount(
      <ImagePane
        pane={pane("image", "/work/shot.png", "image-ready")}
        preview={{ source: READY }}
      />,
    );

    const image = await screen.findByAltText("shot.png");
    Object.defineProperty(image, "naturalWidth", { value: 800 });
    Object.defineProperty(image, "naturalHeight", { value: 600 });
    fireEvent.load(image);

    expect(screen.getByRole("img", { name: "shot.png" })).toBeTruthy();
    expect(screen.getByRole("application", { name: "image viewer" })).toBeTruthy();
    expect(screen.getByText(/800 × 600/)).toBeTruthy();
    expect(screen.getByText(/100%/)).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("application", { name: "image viewer" }), { key: "+" });

    expect(screen.getByText(/115%/)).toBeTruthy();
  });

  test("two fingers pinch and pan the image, and one finger left drags it on", async () => {
    mockFetch(() =>
      Promise.resolve(
        new Response(null, {
          status: 200,
          headers: { "content-length": "48213", "content-type": "image/png" },
        }),
      ),
    );
    const { container } = mount(
      <ImagePane
        pane={pane("image", "/work/shot.png", "image-pinch")}
        preview={{ source: READY }}
      />,
    );

    const image = await screen.findByAltText("shot.png");
    Object.defineProperty(image, "naturalWidth", { value: 800 });
    Object.defineProperty(image, "naturalHeight", { value: 600 });
    fireEvent.load(image);

    const stage = screen.getByRole("application", { name: "image viewer" });
    const frame = container.querySelector<HTMLElement>('[data-pane-ade-slot="media-frame"]');
    // The test DOM gives the stage an empty rect, so client coordinates are stage coordinates.
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 100, clientY: 0 });
    fireEvent.pointerDown(stage, { pointerId: 2, clientX: 200, clientY: 0 });
    // The fingers spread from 100 apart to 200 apart, their midpoint moves from 150 to 200.
    fireEvent.pointerMove(stage, { pointerId: 2, clientX: 300, clientY: 0 });

    expect(screen.getByText(/200%/)).toBeTruthy();
    expect(frame?.style.transform).toContain("translate(-100px, 0px)");

    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 100, clientY: 0 });
    // Finger 2 alone drags the image 10px to the right from where the pinch left it.
    fireEvent.pointerMove(stage, { pointerId: 2, clientX: 310, clientY: 0 });

    expect(frame?.style.transform).toContain("translate(-90px, 0px)");
    expect(screen.getByText(/200%/)).toBeTruthy();
  });
});

describe("the video pane", () => {
  test("shows a loading state while the file is probed", () => {
    mockFetch(() => new Promise<Response>(() => undefined));
    mount(<VideoPane pane={pane("video", "/work/demo.mp4", "video-loading")} />);

    expect(screen.getByText("loading demo.mp4…")).toBeTruthy();
  });

  test("an unsupported file shows the probe error", async () => {
    mockFetch(() => Promise.resolve(new Response(null, { status: 415 })));
    mount(<VideoPane pane={pane("video", "/work/demo.mp4", "video-error")} />);

    expect((await screen.findByRole("alert")).textContent).toContain("unsupported media type");
  });

  test("a ready video shows its metadata and native controls", () => {
    mockFetch(() => new Promise<Response>(() => undefined));
    const { container } = mount(
      <VideoPane
        pane={pane("video", "/work/demo.mp4", "video-ready")}
        preview={{
          source: {
            status: "ready",
            error: null,
            size: 5_242_880,
            mime: "video/mp4",
            url: "/api/media?path=%2Fwork%2Fdemo.mp4",
          },
        }}
      />,
    );

    const video = container.querySelector("video");
    if (!video) throw new Error("video element not rendered");
    Object.defineProperty(video, "videoWidth", { value: 1280 });
    Object.defineProperty(video, "videoHeight", { value: 720 });
    Object.defineProperty(video, "duration", { value: 83 });
    fireEvent.loadedMetadata(video);

    expect(screen.getByText(/1280 × 720 · 1:23/)).toBeTruthy();
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.getAttribute("src")).toContain("/api/media");
  });
});
