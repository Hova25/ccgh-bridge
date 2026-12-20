---
title: Tell whether a git hook is active
order: 2
issue: 208
github:
  state: closed
  pr: 216
  merged_at: 2026-12-20T19:35:36Z
  synced_at: 2026-12-20T21:15:42.454Z
---

# Tell whether a git hook is active

`gitHookState` answers whether git would run a `pre-commit` or `pre-push` hook in a directory:
`active`, `absent`, or `unknown` when it cannot tell. `ccgh doctor` (task 8) reports it to a
person deciding whether their clone is guarded, so the answer must lean towards `unknown` rather
than `active` whenever a hook might be skipped. It asks git for the path (`git rev-parse
--git-path`, which follows `core.hooksPath` and worktrees), applies git's rule for what runs
(Git for Windows runs any file and a `.exe` beside it; elsewhere the user's execute bit counts),
and recognises Husky 9.1.7's wrapper by its content. For that wrapper it reads what Husky's `h`
script does: nothing when `.husky/<name>` is missing or holds no command, nothing when `HUSKY` is
`0`; and since the shell that commits may export `HUSKY` from a start-up file the asking process
does not see, any such file that mentions it makes the answer `unknown`. Tested on real
repositories, each with a home of its own so the developer's start-up files decide nothing. The
test preload also points `GIT_CONFIG_GLOBAL` at an empty file, so the developer's global git
configuration decides nothing either: a `core.hooksPath` there would make "absent" fail on their
machine alone.

**Files**

- Create: `src/git-hooks.ts`
- Modify: `tests/temporary-directory.ts`
- Test: `src/git-hooks.test.ts`

**Interfaces**

- Consumes: nothing.
- Produces, in `src/git-hooks.ts`:
  - `type HookState = "active" | "absent" | "unknown"`
  - `const gitHookState: (input: { directory: string; name: "pre-commit" | "pre-push"; environment?: Record<string, string | undefined>; platform?: NodeJS.Platform }) => HookState`,
    `environment` defaulting to `process.env` and `platform` to `process.platform`. It reads
    `HUSKY`, `HOME` (else `USERPROFILE`), `XDG_CONFIG_HOME` and `CLAUDE_ENV_FILE` from
    `environment`; git itself runs with the process's own environment.

- [ ] **Write the failing test**

`src/git-hooks.test.ts`:

```ts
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
```

The temporary directories are removed by the test preload, `tests/temporary-directory.ts`.

- [ ] **Run it to verify it fails**

```bash
bun test src/git-hooks.test.ts
```

Expected: FAIL, `src/git-hooks.ts` does not exist.

- [ ] **Write the implementation**

`src/git-hooks.ts`:

```ts
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export type HookState = "active" | "absent" | "unknown";
type Environment = Record<string, string | undefined>;

// Husky 9 writes this line into every wrapper under .husky/_, wherever `husky <dir>` puts them.
const huskyWrapper = '. "$(dirname "$0")/h"';

const hookPathOf = ({ directory, name }: { directory: string; name: string }): string | null => {
  try {
    const answer = execFileSync("git", ["rev-parse", "--git-path", `hooks/${name}`], {
      cwd: directory,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    return answer ? resolve(directory, answer) : null;
  } catch {
    return null;
  }
};

// Git for Windows runs a hook whatever its mode, and a `.exe` beside it; elsewhere git skips a
// hook the user may not execute.
const runnableHookOf = ({
  path,
  platform,
}: {
  path: string;
  platform: NodeJS.Platform;
}): string | null => {
  if (platform === "win32") {
    return [path, `${path}.exe`].find((candidate) => existsSync(candidate)) ?? null;
  }

  return existsSync(path) && (statSync(path).mode & 0o100) !== 0 ? path : null;
};

const holdsACommand = (text: string): boolean =>
  text.split(/\r?\n/).some((line) => line.trim() !== "" && !line.trim().startsWith("#"));

const mentionsHusky = (path: string): boolean =>
  existsSync(path) && /\bHUSKY\b/.test(readFileSync(path, "utf8"));

const powerShellProfiles = (home: string): string[] =>
  ["PowerShell", "WindowsPowerShell"].flatMap((folder) => {
    const directory = join(home, "Documents", folder);

    return existsSync(directory)
      ? readdirSync(directory)
          .filter((name) => /profile\.ps1$/i.test(name))
          .map((name) => join(directory, name))
      : [];
  });

// The shell that runs `git commit` may export HUSKY from one of these, and the hook that asks
// would not see it in its own environment.
const startUpFiles = (environment: Environment): string[] => {
  const home = environment.HOME ?? environment.USERPROFILE ?? "";
  const configuration = environment.XDG_CONFIG_HOME ?? join(home, ".config");

  return [
    join(configuration, "husky", "init.sh"),
    ...(home
      ? [".bashrc", ".bash_profile", ".profile", ".zshrc"].map((name) => join(home, name))
      : []),
    ...(environment.CLAUDE_ENV_FILE ? [environment.CLAUDE_ENV_FILE] : []),
    ...(home ? powerShellProfiles(home) : []),
  ];
};

const huskyState = ({
  hook,
  name,
  environment,
}: {
  hook: string;
  name: string;
  environment: Environment;
}): HookState => {
  const script = join(dirname(dirname(hook)), name);

  if (!existsSync(script) || !holdsACommand(readFileSync(script, "utf8"))) return "absent";
  if (environment.HUSKY === "0") return "absent";
  if (startUpFiles(environment).some(mentionsHusky)) return "unknown";

  return "active";
};

export const gitHookState = ({
  directory,
  name,
  environment = process.env,
  platform = process.platform,
}: {
  directory: string;
  name: "pre-commit" | "pre-push";
  environment?: Environment;
  platform?: NodeJS.Platform;
}): HookState => {
  if (!existsSync(directory)) return "unknown";

  const path = hookPathOf({ directory, name });

  if (!path) return "unknown";

  try {
    const hook = runnableHookOf({ path, platform });

    if (!hook) return "absent";
    if (basename(hook) !== name) return "active";

    return readFileSync(hook, "utf8").includes(huskyWrapper)
      ? huskyState({ hook, name, environment })
      : "active";
  } catch {
    return "unknown";
  }
};
```

In `tests/temporary-directory.ts`, import `writeFileSync` beside `mkdtempSync` and `rmSync`, and
add before the `afterAll`:

```ts
// A developer's global git configuration, a core.hooksPath above all, would change what git
// answers the tests on one machine and not on another.
process.env.GIT_CONFIG_GLOBAL = join(run, "gitconfig");
writeFileSync(process.env.GIT_CONFIG_GLOBAL, "");
```

- [ ] **Run the tests to verify they pass**

```bash
bun test src/git-hooks.test.ts
bun run verify
```

Expected: PASS, 12 tests and 1 skipped on Windows, 13 tests on Linux and macOS. Without the
preload change, *is tested without the developer's global git configuration* fails. No other
test of the suite reads the global configuration: `bun run verify` passes with it emptied.

- [ ] **Commit**

```bash
git add src/git-hooks.ts src/git-hooks.test.ts tests/temporary-directory.ts
git commit -m "Tell whether git would run a hook"
```
