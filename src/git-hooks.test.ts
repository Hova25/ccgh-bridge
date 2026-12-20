import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitHookState } from "./git-hooks";

const wrapper = '#!/usr/bin/env sh\n. "$(dirname "$0")/h"';

const repository = () => {
  const root = mkdtempSync(join(tmpdir(), "ccgh-git-hooks-"));
  const home = mkdtempSync(join(tmpdir(), "ccgh-git-hooks-home-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();

  git("init", "-q", "-b", "main");

  const write = (path: string, text: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
    chmodSync(join(root, path), 0o755);
  };
  // A home of its own, so that the developer's real start-up files decide nothing here.
  const environment = { HOME: home, USERPROFILE: home };
  const husky = (script: string) => {
    write(".husky/_/pre-commit", wrapper);
    write(".husky/pre-commit", script);
    git("config", "core.hooksPath", ".husky/_");
  };

  return { root, home, git, write, husky, environment };
};

describe("gitHookState", () => {
  it("is absent when git would find no hook", () => {
    const { root, environment } = repository();

    expect(gitHookState({ directory: root, name: "pre-commit", environment })).toBe("absent");
  });

  it("is active for a hook of any other kind", () => {
    const { root, write, environment } = repository();

    write(".git/hooks/pre-commit", "#!/bin/sh\nexit 1\n");

    expect(gitHookState({ directory: root, name: "pre-commit", environment })).toBe("active");
  });

  it("follows core.hooksPath and finds the hook git would run", () => {
    const { root, write, git, environment } = repository();

    write("elsewhere/pre-push", "#!/bin/sh\nexit 0\n");
    git("config", "core.hooksPath", "elsewhere");

    expect(gitHookState({ directory: root, name: "pre-push", environment })).toBe("active");
    expect(gitHookState({ directory: root, name: "pre-commit", environment })).toBe("absent");
  });

  it("is active from a worktree, whose hooks are the clone's", () => {
    const { root, write, git, environment } = repository();

    write(".git/hooks/pre-commit", "#!/bin/sh\nexit 0\n");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");

    const worktree = `${root}-side`;

    git("worktree", "add", "-q", "-b", "side", worktree);

    expect(gitHookState({ directory: worktree, name: "pre-commit", environment })).toBe("active");
  });

  it("runs a hook on Windows whatever its mode, and the .exe beside it", () => {
    const { root, write, environment } = repository();

    write(".git/hooks/pre-commit.exe", "MZ");

    expect(
      gitHookState({ directory: root, name: "pre-commit", environment, platform: "win32" }),
    ).toBe("active");
    expect(
      gitHookState({ directory: root, name: "pre-commit", environment, platform: "linux" }),
    ).toBe("absent");
  });

  it.skipIf(process.platform === "win32")(
    "is absent elsewhere for a hook the user may not execute",
    () => {
      const { root, write, environment } = repository();

      write(".git/hooks/pre-commit", "#!/bin/sh\nexit 1\n");
      chmodSync(join(root, ".git/hooks/pre-commit"), 0o644);

      expect(gitHookState({ directory: root, name: "pre-commit", environment })).toBe("absent");
    },
  );

  it("is active for Husky's wrapper when the script it runs holds a command", () => {
    const { root, husky, environment } = repository();

    husky("bun hooks/git/check-staged.ts\n");

    expect(gitHookState({ directory: root, name: "pre-commit", environment })).toBe("active");
  });

  it("is absent for Husky's wrapper when the script is missing or holds no command", () => {
    const { root, husky, write, environment } = repository();

    husky("# nothing yet\n\n");
    expect(gitHookState({ directory: root, name: "pre-commit", environment })).toBe("absent");

    write(".husky/_/pre-push", wrapper);
    expect(gitHookState({ directory: root, name: "pre-push", environment })).toBe("absent");
  });

  it("is absent when HUSKY is 0 in the environment", () => {
    const { root, husky, environment } = repository();

    husky("bun run verify\n");

    expect(
      gitHookState({
        directory: root,
        name: "pre-commit",
        environment: { ...environment, HUSKY: "0" },
      }),
    ).toBe("absent");
  });

  it("is unknown when a start-up file the committing shell reads mentions HUSKY", () => {
    for (const file of [
      ".config/husky/init.sh",
      ".bashrc",
      ".profile",
      ".zshrc",
      "Documents/PowerShell/Microsoft.PowerShell_profile.ps1",
    ]) {
      const { root, home, husky, environment } = repository();

      husky("bun run verify\n");
      mkdirSync(join(home, file, ".."), { recursive: true });
      writeFileSync(join(home, file), "export HUSKY=0\n");

      expect(gitHookState({ directory: root, name: "pre-commit", environment }), file).toBe(
        "unknown",
      );
    }
  });

  it("is unknown when the file CLAUDE_ENV_FILE names mentions HUSKY", () => {
    const { root, home, husky, environment } = repository();
    const file = join(home, "claude.env");

    husky("bun run verify\n");
    writeFileSync(file, "HUSKY=0\n");

    expect(
      gitHookState({
        directory: root,
        name: "pre-commit",
        environment: { ...environment, CLAUDE_ENV_FILE: file },
      }),
    ).toBe("unknown");
  });

  it("is unknown when the directory does not exist or is not in a repository", () => {
    const { root, environment } = repository();
    const outside = mkdtempSync(join(tmpdir(), "ccgh-not-a-repository-"));

    expect(
      gitHookState({ directory: join(root, "missing"), name: "pre-commit", environment }),
    ).toBe("unknown");
    expect(
      gitHookState({
        directory: outside,
        name: "pre-commit",
        environment,
      }),
    ).toBe("unknown");
  });

  // A core.hooksPath in the developer's own configuration would make "absent" fail on their
  // machine alone.
  it("is tested without the developer's global git configuration", () => {
    expect(process.env.GIT_CONFIG_GLOBAL).toStartWith(tmpdir());
    expect(execFileSync("git", ["config", "--global", "--list"], { encoding: "utf8" })).toBe("");
  });
});
