import { createRemoteHost, HOST_STDERR_KEPT, type Host, type HostId } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import { GOODBYE_MS, HELLO_TIMEOUT_MS } from "./limits.ts";
import { connectOverLines, HELPER_PROTOCOL, type HelperHello, readLines } from "./lines.ts";

const log = createLogger("host");

/** @public A live connection to a helper, returned by `connectHelper`. */
export interface HelperConnection {
  host: Host;
  hello: HelperHello;
  /** Settles when the helper goes away, however it did. */
  closed: Promise<void>;
  dispose(): void;
}

/** Why a helper that said hello is not the one to use, or null when it is. */
function helperMismatch(id: HostId, hello: HelperHello, wanted: string): string | null {
  if (hello.protocol !== HELPER_PROTOCOL) {
    return `the helper on host ${id} speaks protocol ${hello.protocol} and this server speaks ${HELPER_PROTOCOL}: rebuild it with \`bun run build:host\`, or reinstall the helper at helperPath`;
  }
  if (hello.id !== wanted) {
    return `the helper on host ${id} is build ${hello.id}, not this server's build ${wanted}: rebuild it with \`bun run build:host\`, or reinstall the helper at helperPath`;
  }
  return null;
}

// @unit host.connect-helper Start a helper and reach the host it serves
// `command` is whatever puts a helper's standard input and output in reach: the
// helper itself, or `ssh host helper`. A command that never says hello, or ends
// first, fails with its own error output, which is where a refused login shows. A helper
// that speaks another protocol, or is not the build `helperId` names, is refused: it would
// answer calls this server does not mean. A helper that could not get the user's login
// environment still serves, from the one it was started with, and the server logs a warning
// naming the host and the reason, so a program missing from PATH there has an explanation.
/** @public The SSH host connects through it. */
export async function connectHelper(
  id: HostId,
  command: readonly string[],
  options: {
    helperId: string;
    helloTimeoutMs?: number;
    warn?: (message: string) => void;
  },
): Promise<HelperConnection> {
  const child = Bun.spawn({ cmd: [...command], stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  let stderr = "";
  void (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of child.stderr) {
      stderr = `${stderr}${decoder.decode(chunk, { stream: true })}`.slice(-HOST_STDERR_KEPT);
    }
  })();

  const send = (line: string): void => {
    child.stdin.write(`${line}\n`);
    child.stdin.flush();
  };
  const connection = connectOverLines(send, readLines(child.stdout));
  const closed = connection.closed.then(() => undefined);
  // NOTE: Closing its input is the polite goodbye: the helper then stops every process it
  // started and exits. A helper that does not (or a command that is not one) is
  // killed after a moment, so ending a connection never leaves it running.
  const dispose = (): void => {
    try {
      child.stdin.end();
    } catch {}
    const force = setTimeout(() => child.kill(), GOODBYE_MS);
    void child.exited.then(() => clearTimeout(force));
  };

  const timeoutMs = options.helloTimeoutMs ?? HELLO_TIMEOUT_MS;
  const timer = setTimeout(dispose, timeoutMs);
  let hello: HelperHello;
  try {
    hello = await connection.hello;
  } catch {
    await Promise.race([child.exited, Bun.sleep(200)]);
    const reason = stderr.trim().split("\n").at(-1)?.trim();
    dispose();
    throw new Error(
      reason
        ? `could not reach host ${id}: ${reason}`
        : `could not reach host ${id}: ${command[0] ?? "the command"} did not start a helper`,
    );
  } finally {
    clearTimeout(timer);
  }

  const mismatch = helperMismatch(id, hello, options.helperId);
  if (mismatch) {
    dispose();
    throw new Error(mismatch);
  }

  if (!hello.environment.captured) {
    (options.warn ?? log.warn)(
      `host ${id} runs programs without the user's login environment, so a tool they have in a terminal there may not be found: ${hello.environment.reason}`,
    );
  }

  if (hello.ripgrepFailure !== undefined) {
    (options.warn ?? log.warn)(
      `the helper on host ${id} could not unpack its ripgrep, so search there uses an \`rg\` on the user's login PATH if there is one: ${hello.ripgrepFailure}`,
    );
  }

  let host: Host;
  try {
    host = await createRemoteHost(id, connection.link);
  } catch (error) {
    // NOTE: A helper that said hello and then failed must not be left running.
    dispose();
    throw error;
  }
  return { host, hello, closed, dispose };
}
