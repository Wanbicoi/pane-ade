import { describe, expect, spyOn, test } from "bun:test";
import type { ConfigPush, Snapshot } from "@pane-ade/protocol";
import type { StateSource } from "./state-sync.ts";
import { WsHub } from "./ws.ts";

interface Frame {
  method: string;
  params?: unknown;
}

const CONFIG: ConfigPush = {
  keymap: { leader: "space", timeoutMs: 1000, bindings: {} },
  sections: {},
  customCss: false,
};

const SNAPSHOT: Snapshot = {
  rev: 0,
  workspaces: [],
  activeWorkspaceId: null,
  panes: [],
  surfaces: {},
};

class FakeClient {
  readyState = 1;
  readonly frames: Frame[] = [];

  send(data: string): void {
    this.frames.push(JSON.parse(data) as Frame);
  }

  close(): void {
    this.readyState = 3;
  }

  methods(): string[] {
    return this.frames.map((frame) => frame.method);
  }
}

function stateSource(overrides: Partial<StateSource> = {}): StateSource {
  return {
    config: () => CONFIG,
    snapshot: async () => SNAPSHOT,
    views: async () => [],
    ...overrides,
  };
}

describe("websocket open", () => {
  test("pushes the config before the snapshot", async () => {
    const hub = new WsHub();
    hub.attachState(stateSource());
    const client = new FakeClient();

    await hub.open(client);

    expect(client.methods()).toEqual(["state.config", "state.snapshot"]);
    expect(client.frames[0]?.params).toEqual(CONFIG);
    expect(client.frames[1]?.params).toEqual(SNAPSHOT);
  });

  test("sends nothing when no state source is attached", async () => {
    const hub = new WsHub();
    const client = new FakeClient();

    await hub.open(client);

    expect(client.frames).toEqual([]);
    expect(hub.clients.size).toBe(1);
  });

  test("a failing snapshot still delivers the config and keeps the client", async () => {
    const warned = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const hub = new WsHub();
      hub.attachState(
        stateSource({
          snapshot: async () => {
            throw new Error("layout row is unreadable");
          },
        }),
      );
      const client = new FakeClient();

      await hub.open(client);

      expect(client.methods()).toEqual(["state.config"]);
      expect(warned.mock.calls.flat().join(" ")).toContain("layout row is unreadable");
      expect(hub.clients.has(client)).toBe(true);
    } finally {
      warned.mockRestore();
    }
  });

  test("a snapshot that resolves after the client closed is not sent", async () => {
    let release: (snapshot: Snapshot) => void = () => {};
    const hub = new WsHub();
    hub.attachState(
      stateSource({
        snapshot: () =>
          new Promise<Snapshot>((resolve) => {
            release = resolve;
          }),
      }),
    );
    const client = new FakeClient();

    const opened = hub.open(client);
    client.close();
    hub.close(client);
    release(SNAPSHOT);
    await opened;

    expect(client.methods()).toEqual(["state.config"]);
  });
});

describe("websocket pushes", () => {
  test("broadcast reaches every open client and skips a closed one", () => {
    const hub = new WsHub();
    const open = new FakeClient();
    const closed = new FakeClient();
    closed.readyState = 3;
    hub.clients.add(open);
    hub.clients.add(closed);

    hub.broadcast("config.customCssChanged", { present: true });

    expect(open.frames).toEqual([{ method: "config.customCssChanged", params: { present: true } }]);
    expect(closed.frames).toEqual([]);
  });

  test("send omits params when the push carries none", () => {
    const hub = new WsHub();
    const client = new FakeClient();
    hub.clients.add(client);

    hub.send("pane.ping", undefined);

    expect(client.frames).toEqual([{ method: "pane.ping" }]);
  });

  test("close drops the client from later pushes", () => {
    const hub = new WsHub();
    const client = new FakeClient();
    hub.clients.add(client);

    hub.close(client);
    hub.send("pane.ping", {});

    expect(client.frames).toEqual([]);
    expect(hub.clients.size).toBe(0);
  });
});

interface FlakyClient {
  readyState: number;
  sent: string[];
  closed: number;
  send(data: string): void;
  close(): void;
}

function flakyClient(fails = false): FlakyClient {
  return {
    readyState: 1,
    sent: [],
    closed: 0,
    send(data) {
      if (fails) throw new Error("socket closed");
      this.sent.push(data);
    },
    close() {
      this.closed += 1;
    },
  };
}

describe("websocket delivery failures", () => {
  test("a failing client does not stop the others", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const hub = new WsHub();
      const bad = flakyClient(true);
      const good = flakyClient();
      hub.clients.add(bad);
      hub.clients.add(good);

      hub.send("state.test", { ok: true });

      expect(good.sent).toHaveLength(1);
      expect(JSON.parse(good.sent[0] ?? "")).toEqual({
        method: "state.test",
        params: { ok: true },
      });
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  test("closes a client after three failures and keeps the others", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const hub = new WsHub();
      const bad = flakyClient(true);
      const good = flakyClient();
      hub.clients.add(bad);
      hub.clients.add(good);

      hub.send("state.one", {});
      hub.send("state.two", {});
      expect(hub.clients.has(bad)).toBe(true);
      expect(bad.closed).toBe(0);

      hub.send("state.three", {});

      expect(hub.clients.has(bad)).toBe(false);
      expect(bad.closed).toBe(1);
      expect(good.sent).toHaveLength(3);
    } finally {
      warn.mockRestore();
    }
  });

  test("a successful send resets the failure count", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const hub = new WsHub();
      let fail = true;
      const flaky: FlakyClient = {
        readyState: 1,
        sent: [],
        closed: 0,
        send(data) {
          if (fail) throw new Error("temporary");
          this.sent.push(data);
        },
        close() {
          this.closed += 1;
        },
      };
      hub.clients.add(flaky);

      hub.send("state.one", {});
      fail = false;
      hub.send("state.two", {});
      fail = true;
      hub.send("state.three", {});
      hub.send("state.four", {});
      expect(flaky.closed).toBe(0);

      hub.send("state.five", {});
      expect(flaky.closed).toBe(1);
    } finally {
      warn.mockRestore();
    }
  });
});
