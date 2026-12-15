import { describe, expect, test } from "bun:test";
import type { HostsConfig, SshHostConfig } from "@pane-ade/core";
import { createLocalHost } from "@pane-ade/core/local-host";
import type { HelperConnection } from "./connect.ts";
import { createConfiguredHostLookup } from "./lookup.ts";

const troy: SshHostConfig = { type: "ssh", destination: "troy@localhost", sshArgs: [] };
const devbox: SshHostConfig = { type: "ssh", destination: "me@devbox", sshArgs: [] };

function fakeConnection(id: string) {
  let lose: () => void = () => undefined;
  const closed = new Promise<void>((resolve) => {
    lose = resolve;
  });
  const state = { disposed: 0 };
  const connection: HelperConnection = {
    host: { ...createLocalHost(), id },
    hello: {
      id: "0123456789abcdef",
      protocol: 2,
      home: "/home/far",
      environment: { captured: true },
    },
    closed,
    dispose: () => {
      state.disposed++;
      lose();
    },
  };
  return { connection, state, lose };
}

function setup(initial: HostsConfig) {
  let config = initial;
  const made: Array<ReturnType<typeof fakeConnection>> = [];
  const asked: string[] = [];
  const lookup = createConfiguredHostLookup(
    () => config,
    async (id) => {
      asked.push(id);
      const next = fakeConnection(id);
      made.push(next);
      return next.connection;
    },
  );
  return {
    lookup,
    made,
    asked,
    configure: (next: HostsConfig) => {
      config = next;
    },
  };
}

describe("the configured host lookup", () => {
  test("`local` is always there and never connects anything", async () => {
    const { lookup, asked } = setup({ troy });
    expect((await lookup.get("local"))?.id).toBe("local");
    expect(asked).toEqual([]);
  });

  test("a name that is not configured is no host", async () => {
    const { lookup } = setup({ troy });
    expect(await lookup.get("ghost")).toBeNull();
  });

  test("connects a host when it is first asked for, and keeps the connection", async () => {
    const { lookup, asked } = setup({ troy });
    expect(asked).toEqual([]);
    const first = await lookup.get("troy");
    const second = await lookup.get("troy");
    expect(first?.id).toBe("troy");
    expect(second).toBe(first);
    expect(asked).toEqual(["troy"]);
  });

  test("callers that ask while it connects share the one attempt", async () => {
    const { lookup, asked } = setup({ troy });
    const [a, b, c] = await Promise.all([
      lookup.get("troy"),
      lookup.get("troy"),
      lookup.get("troy"),
    ]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(asked).toEqual(["troy"]);
  });

  test("two hosts are two connections", async () => {
    const { lookup, asked } = setup({ troy, devbox });
    await lookup.get("troy");
    await lookup.get("devbox");
    expect(asked).toEqual(["troy", "devbox"]);
  });

  test("a lost connection is dropped, so the next ask connects again", async () => {
    const { lookup, made } = setup({ troy });
    await lookup.get("troy");
    made[0]?.lose();
    await Bun.sleep(10);
    await lookup.get("troy");
    expect(made).toHaveLength(2);
  });

  test("a host that cannot be reached rejects with the reason and is tried again next time", async () => {
    let attempts = 0;
    const lookup = createConfiguredHostLookup(
      () => ({ troy }),
      async () => {
        attempts++;
        if (attempts === 1) throw new Error("could not reach host troy: Connection refused");
        return fakeConnection("troy").connection;
      },
    );
    await expect(lookup.get("troy")).rejects.toThrow("Connection refused");
    expect((await lookup.get("troy"))?.id).toBe("troy");
    expect(attempts).toBe(2);
  });

  test("an edited entry ends the old connection and opens a new one", async () => {
    const { lookup, made, configure } = setup({ troy });
    await lookup.get("troy");
    configure({ troy: { ...troy, destination: "troy@elsewhere" } });
    await lookup.get("troy");
    expect(made).toHaveLength(2);
    expect(made[0]?.state.disposed).toBe(1);
  });

  test("an entry removed from the config ends its connection and is no host", async () => {
    const { lookup, made, configure } = setup({ troy });
    await lookup.get("troy");
    configure({});
    expect(await lookup.get("troy")).toBeNull();
    expect(made[0]?.state.disposed).toBe(1);
  });

  test("disposing ends every connection", async () => {
    const { lookup, made } = setup({ troy, devbox });
    await lookup.get("troy");
    await lookup.get("devbox");
    lookup.dispose();
    await Bun.sleep(10);
    expect(made.map((one) => one.state.disposed)).toEqual([1, 1]);
  });
});
