import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureLoginEnvironment, printEnvironment } from "./login-environment.ts";

const helper = join(import.meta.dir, "helper-main.ts");
const program = [process.execPath, helper];

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "pane-ade-login-"));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe("the login environment", () => {
  test.skipIf(process.platform === "win32")(
    "is what the user's login profile sets, on top of the environment it started with",
    async () => {
      await writeFile(
        join(home, ".profile"),
        "echo 'a banner a profile may print'\nexport PANE_ADE_FROM_PROFILE=yes\n",
      );
      const login = await captureLoginEnvironment("/bin/sh", program, {
        env: { PATH: process.env.PATH, HOME: home, PANE_ADE_KEPT: "kept" },
      });
      expect(login.captured).toBe(true);
      if (!login.captured) return;
      expect(login.env.PANE_ADE_FROM_PROFILE).toBe("yes");
      expect(login.env.PANE_ADE_KEPT).toBe("kept");
      expect(login.env.PANE_ADE_PRINT_ENVIRONMENT).toBeUndefined();
    },
  );

  test("on Windows there is no login shell: it is the environment given, and no shell runs", async () => {
    const result = await captureLoginEnvironment("/no/such/shell", program, {
      platform: "win32",
      env: { PATH: "C:\\bin", HOME_TEST: "kept", DROPPED: undefined },
    });
    expect(result).toEqual({ captured: true, env: { PATH: "C:\\bin", HOME_TEST: "kept" } });
  });

  test.skipIf(process.platform === "win32")(
    "a shell that cannot be run is a failure with its reason, not an exception",
    async () => {
      const login = await captureLoginEnvironment(join(home, "no-such-shell"), program);
      expect(login.captured).toBe(false);
      if (login.captured) return;
      expect(login.reason).toContain("no-such-shell");
    },
  );

  test.skipIf(process.platform === "win32")(
    "a shell that prints no environment is a failure naming what it said",
    async () => {
      const shell = join(home, "mute-shell");
      await writeFile(shell, "#!/bin/sh\necho 'profile error' >&2\nexit 3\n", { mode: 0o755 });
      const login = await captureLoginEnvironment(shell, program);
      expect(login).toEqual({
        captured: false,
        reason: `the login shell ${shell} did not print its environment (exit 3): profile error`,
      });
    },
  );

  test.skipIf(process.platform === "win32")(
    "a shell that does not answer in time is a failure, and is stopped",
    async () => {
      const shell = join(home, "slow-shell");
      await writeFile(shell, "#!/bin/sh\nsleep 30\n", { mode: 0o755 });
      const started = Date.now();
      const login = await captureLoginEnvironment(shell, program, { timeoutMs: 200 });
      expect(login.captured).toBe(false);
      if (login.captured) return;
      expect(login.reason).toContain("did not answer within 200 ms");
      expect(Date.now() - started).toBeLessThan(5000);
    },
  );

  test("printing leaves out the marker that asked for it", () => {
    let written = "";
    process.env.PANE_ADE_PRINT_ENVIRONMENT = "1";
    try {
      printEnvironment((text) => {
        written = text;
      });
    } finally {
      delete process.env.PANE_ADE_PRINT_ENVIRONMENT;
    }
    expect(written).not.toContain("PANE_ADE_PRINT_ENVIRONMENT");
  });
});
