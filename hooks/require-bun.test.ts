import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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

const executable = async (file: string, does = ""): Promise<void> => {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `#!/bin/sh\n${does}\n`, { mode: 0o755 });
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
    expect(answer.systemMessage).toContain("ccgh cannot run");
    expect(answer.systemMessage).toContain("neither its hooks nor its commands");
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

describe("the hook that judges a call", () => {
  // Claude Code starts it with sh, or with PowerShell on a Windows without Git Bash.
  const shells = process.platform === "win32" ? ["sh", "powershell"] : ["sh"];
  const windows = process.env.SystemRoot ?? "";

  const bun = async ({ shell, code }: { shell: string; code: number }): Promise<void> => {
    if (shell === "sh") {
      await executable(join(path, "bun"), `echo "$1"; exit ${code}`);
    } else {
      await writeFile(join(path, "bun.cmd"), `@echo %~1\r\n@exit /b ${code}\r\n`);
    }
  };

  // Everything Claude Code would hand down but the PATH: given only a few variables, PowerShell
  // took from 11 to 42 seconds to answer on GitHub's Windows machines, and 3 at most given all.
  const environment = (): Record<string, string | undefined> => ({
    ...Object.fromEntries(
      Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH"),
    ),
    PATH: path,
  });

  // The plugin stands in a directory with a space, and Claude Code writes its path in the command.
  const judge = async (shell: string): Promise<{ code: number; output: string; root: string }> => {
    const { hooks } = JSON.parse(await readFile(join(import.meta.dir, "hooks.json"), "utf8"));
    const root = join(home, "a plugin").replaceAll("\\", "/");
    const command = (hooks.PreToolUse[0].hooks[0].command as string).replace(
      /\$\{CLAUDE_PLUGIN_ROOT\}/g,
      () => root,
    );
    const child = spawnSync(
      shell === "sh"
        ? [sh(), "-c", command]
        : [
            join(windows, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
            ...["-NoProfile", "-NonInteractive", "-Command", command],
          ],
      { env: environment(), stderr: "pipe" },
    );

    return { code: child.exitCode ?? -1, output: child.stdout.toString().trim(), root };
  };

  it.each(shells)(
    "lets the call through, answering nothing, when %s finds no Bun",
    async (shell) => {
      expect(await judge(shell)).toMatchObject({ code: 0, output: "" });
    },
  );

  it.each(shells.flatMap((shell) => [0, 1, 2, 7].map((code) => ({ shell, code }))))(
    "answers $code through $shell when Bun does, so that a failure is seen",
    async ({ shell, code }) => {
      await bun({ shell, code });

      const judged = await judge(shell);

      expect(judged).toMatchObject({ code, output: `${judged.root}/hooks/run.ts` });
    },
  );
});
