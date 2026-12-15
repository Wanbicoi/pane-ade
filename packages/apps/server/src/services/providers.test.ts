import { describe, expect, test } from "bun:test";
import { withListenAddress } from "./providers.ts";

describe("withListenAddress", () => {
  test("gives the children the host and port the boot validated", () => {
    const env = withListenAddress({ PATH: "/bin" }, { host: "127.0.0.1", port: 4999 });
    expect(env).toEqual({ PATH: "/bin", PANE_ADE_HOST: "127.0.0.1", PANE_ADE_PORT: "4999" });
  });

  test("replaces an address inherited from the process environment", () => {
    const inherited = { PANE_ADE_HOST: "0.0.0.0", PANE_ADE_PORT: "1" };
    const env = withListenAddress(inherited, { host: "127.0.0.1", port: 4999 });
    expect(env.PANE_ADE_PORT).toBe("4999");
    expect(env.PANE_ADE_HOST).toBe("127.0.0.1");
  });

  test("leaves the base environment untouched", () => {
    const base = { PATH: "/bin" };
    withListenAddress(base, { host: "127.0.0.1", port: 4999 });
    expect(base).toEqual({ PATH: "/bin" });
  });
});
