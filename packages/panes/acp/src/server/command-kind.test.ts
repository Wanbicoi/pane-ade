import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import { commandKind, skillsOnDisk } from "./command-kind.ts";
import { hostFiles } from "./files.ts";

describe("commandKind", () => {
  let cwd = "";
  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "acp-kind-"));
  });
  afterEach(() => rm(cwd, { recursive: true, force: true }));

  test("a folder with a SKILL.md in the project's skills is a skill; a bare file or folder is not", async () => {
    const skills = join(cwd, ".claude", "skills");
    await mkdir(join(skills, "grind"), { recursive: true });
    await writeFile(join(skills, "grind", "SKILL.md"), "# grind");
    await mkdir(join(skills, "empty"), { recursive: true });
    await writeFile(join(skills, "stray.md"), "x");
    const onDisk = await skillsOnDisk(hostFiles(createLocalHost()), cwd);
    expect(commandKind("grind", onDisk)).toBe("skill");
    expect(commandKind("empty", onDisk)).toBe("command");
    expect(commandKind("stray", onDisk)).toBe("command");
  });

  test("skills on a host are found in that host's project and home, not this machine's", async () => {
    const home = await mkdtemp(join(tmpdir(), "acp-kind-home-"));
    try {
      await mkdir(join(home, ".claude", "skills", "mine"), { recursive: true });
      await writeFile(join(home, ".claude", "skills", "mine", "SKILL.md"), "# mine");
      await mkdir(join(cwd, ".claude", "skills", "grind"), { recursive: true });
      await writeFile(join(cwd, ".claude", "skills", "grind", "SKILL.md"), "# grind");
      const files = hostFiles({ ...createLocalHost(), id: "far", home });
      const onDisk = await skillsOnDisk(files, cwd);
      expect(commandKind("mine", onDisk)).toBe("skill");
      expect(commandKind("grind", onDisk)).toBe("skill");
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test.skipIf(process.platform === "win32")(
    "a skill the agent's user cannot read is skipped and reported; the others still show",
    async () => {
      const skills = join(cwd, ".claude", "skills");
      await mkdir(join(skills, "grind"), { recursive: true });
      await writeFile(join(skills, "grind", "SKILL.md"), "# grind");
      await mkdir(join(skills, "locked"), { recursive: true });
      await writeFile(join(skills, "locked", "SKILL.md"), "# locked");
      await chmod(join(skills, "locked"), 0o000);
      const skipped: string[] = [];
      try {
        const onDisk = await skillsOnDisk(hostFiles(createLocalHost()), cwd, (path) =>
          skipped.push(path),
        );
        expect(commandKind("grind", onDisk)).toBe("skill");
        expect(commandKind("locked", onDisk)).toBe("command");
        expect(skipped).toEqual([join(skills, "locked", "SKILL.md")]);
      } finally {
        await chmod(join(skills, "locked"), 0o755);
      }
    },
  );

  test("a plugin's skill, a bundled skill and an MCP prompt are told apart from a command", () => {
    const none = new Set<string>();
    expect(commandKind("acme:review", none)).toBe("skill");
    expect(commandKind("simplify", none)).toBe("skill");
    expect(commandKind("mcp:docs:search", none)).toBe("mcp");
    expect(commandKind("compact", none)).toBe("command");
  });
});
