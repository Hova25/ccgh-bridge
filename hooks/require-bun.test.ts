import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "../tests/processes";

const script = join(import.meta.dir, "require-bun.sh");

// The hook runs where Bun may be missing, so it is exercised by the shell Claude Code hands it
// to: sh, which on Windows is the one Git for Windows ships.
const sh = (): string => {
  if (process.platform !== "win32") return "/bin/sh";

  // git can resolve to Git\cmd or to Git\mingw64\bin, so the install's root is searched for.
  let directory = dirname(Bun.which("git") ?? "");

  for (let depth = 0; depth < 4; depth += 1) {
    const shipped = join(directory, "usr", "bin", "sh.exe");

    if (existsSync(shipped)) return shipped;

    directory = dirname(directory);
  }

  throw new Error("no Git for Windows sh beside git to run the hook");
};

let home = "";
let path = "";

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "ccgh-bun-"));
  path = join(home, "path");
  await mkdir(path);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const executable = async (file: string): Promise<void> => {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, "#!/bin/sh\n", { mode: 0o755 });
};

const start = (): { code: number; output: string } => {
  const child = spawnSync([sh(), script], { env: { HOME: home, PATH: path } });

  return { code: child.exitCode ?? -1, output: child.stdout.toString() };
};

type Answer = {
  systemMessage: string;
  hookSpecificOutput: { hookEventName: string; additionalContext: string };
};

describe("require-bun", () => {
  it("says nothing when Bun is on the PATH", async () => {
    await executable(join(path, "bun"));

    expect(start()).toEqual({ code: 0, output: "" });
  });

  it("tells the user how to install Bun, on every system, when it is missing", () => {
    const { code, output } = start();
    const answer = JSON.parse(output) as Answer;

    expect(code).toBe(0);
    expect(answer.systemMessage).toContain("hooks are not running");
    // Between backquotes, so that no punctuation sticks to a command the user copies.
    expect(answer.systemMessage).toContain("`irm bun.sh/install.ps1 | iex`");
    expect(answer.systemMessage).toContain("`curl -fsSL https://bun.sh/install | bash`");
    expect(answer.systemMessage).toContain("new terminal");
    expect(answer.hookSpecificOutput.hookEventName).toBe("SessionStart");
    expect(answer.hookSpecificOutput.additionalContext).toContain("none of its guards is enforced");
  });

  it.each(["bun", "bun.exe"])(
    "asks for a new start rather than an install when ~/.bun/bin/%s exists but is not on the PATH",
    async (name) => {
      await executable(join(home, ".bun", "bin", name));

      const { code, output } = start();
      const answer = JSON.parse(output) as Answer;

      expect(code).toBe(0);
      expect(answer.systemMessage).toContain("not on the PATH Claude Code was started with");
      expect(answer.systemMessage).toContain("new terminal");
      expect(answer.systemMessage).not.toContain("bun.sh/install.ps1");
      expect(answer.hookSpecificOutput.additionalContext).toContain(
        "none of its guards is enforced",
      );
    },
  );
});
