---
title: Report git hooks and the required check
order: 8
issue: 214
github:
  state: closed
  pr: 222
  merged_at: 2026-12-20T21:00:33Z
  synced_at: 2026-12-20T21:15:42.457Z
---

# Report git hooks and the required check

`ccgh doctor` gains two findings, both read-only, after the existing ones and before the
closing note.

- **Git hooks.** Whether git runs a hook before a commit and before a push, read with
  `gitHookState` from task 2 in the repository root. When one is absent, the finding is a `note`
  saying that CI alone checks then; `?` when git cannot say. It is never a `fix`: the git hooks
  spare a developer a round trip to CI, and CI is the gate.
- **Required check.** Whether the base branch requires the `validate` check, through branch
  protection or a ruleset. Each is read with `gh api` and a `--jq` that keeps only the names of
  the required checks. When neither requires it, the finding is a `warn`, a new verdict, giving
  the exact ruleset to create and the side effect that ruleset has on the bridge's commits.

A `warn` leaves the exit code alone: `ccgh doctor` still exits 0 on a repository whose base
branch requires no `validate`, as it did before, so no contract breaks. Only `fix` makes it exit
1. `ccgh doctor --strict` exits 1 on a `warn` too, for whoever wants a check that fails on it.
The README says so.

**Files**

- Modify: `src/commands/doctor.ts`, `bin/ccgh`, `README.md`
- Test: `src/commands/doctor.test.ts`

**Interfaces**

- Consumes: `gitHookState({ directory, name })` and `HookState` from `src/git-hooks.ts`, task 2.
- Produces:
  - `diagnose({ cwd, run, gitHook? })`, whose new `gitHook` replaces the git reads of the hooks
    finding; `ccgh doctor` and `ccgh init` leave it out and read the repository root.
  - `"warn"` among the verdicts of `Finding`.
  - `exitCode({ findings, strict })`: 1 on a `fix`, and on a `warn` when `strict`; 0 otherwise.
  - `ccgh doctor [--strict]`.

- [ ] **Write the failing test**

`src/commands/doctor.test.ts` becomes the file below. Every `diagnose` it already called now
passes `gitHook: active`, and the verdict lists it compares gain the two findings before the
note. Its fake `gh` answers the two new reads as a repository whose protection requires
`validate`. Its "only reads" pattern is unchanged, since the new reads match it. The new cases
come before the last one.

```ts
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Run } from "../default-branch";
import type { HookState } from "../git-hooks";
import { diagnose, exitCode, type Finding, report } from "./doctor";

let root = "";

const configure = (settings: Record<string, unknown>) =>
  writeFile(join(root, "ccgh.json"), `${JSON.stringify(settings)}\n`, "utf8");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-doctor-"));
  await mkdir(join(root, ".git"));
  await mkdir(join(root, ".github", "workflows"), { recursive: true });
  await configure({ repository: "o/r", action: "Hova25/ccgh-bridge@v1" });
  await writeFile(
    join(root, ".github", "workflows", "ccgh-validate.yml"),
    "on:\n  pull_request:\n    branches: [main]\n",
    "utf8",
  );
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const permission =
  "gh api repos/o/r/actions/permissions/workflow --jq .can_approve_pull_request_reviews";
const branchChecks =
  "gh api repos/o/r/branches/main --jq [.protection.required_status_checks|(.contexts//[])[],((.checks//[])[]|.context)]";
const ruleChecks =
  'gh api repos/o/r/rules/branches/main?per_page=100 --jq [.[]|select(.type=="required_status_checks")|(.parameters.required_status_checks//[])[].context]';

const active = (): HookState => "active";

// Every command answers as a healthy repository would, unless an answer overrides it. An answer
// that is an Error is thrown, the way a failing command throws; a command nobody described fails
// the same way, so the doctor cannot quietly start asking something new.
const world = (overrides: Record<string, string | Error> = {}): Run & { asked: string[] } => {
  const asked: string[] = [];
  const healthy: Record<string, string> = {
    "gh --version": "gh version 2.80.0",
    "gh auth status": "Logged in",
    "gh api repos/o/r --jq .default_branch": "main",
    "gh api repos/Hova25/ccgh-bridge --jq .visibility": "public",
    "gh api repos/Hova25/ccgh-bridge/commits/v1 --jq .sha": "abc123",
    [permission]: "true",
    [branchChecks]: '["validate"]',
    [ruleChecks]: "[]",
  };
  const run: Run = ({ command, args }) => {
    const line = [command, ...args].join(" ");
    const answer = overrides[line] ?? healthy[line] ?? new Error(`unexpected: ${line}`);

    asked.push(line);

    if (answer instanceof Error) throw answer;

    return answer;
  };

  return Object.assign(run, { asked });
};

const verdicts = (findings: Finding[]) => findings.map((finding) => finding.verdict);

describe("ccgh doctor", () => {
  it("finds nothing to fix in a healthy repository, and still notes the approval", () => {
    const findings = diagnose({ cwd: root, gitHook: active, run: world() });

    expect(verdicts(findings)).toEqual(["ok", "ok", "ok", "ok", "ok", "ok", "ok", "note"]);
    expect(findings.at(-1)?.text).toContain("GITHUB_TOKEN");
    // On a branch with no open pull request the bridge's commits start nothing to approve.
    expect(findings.at(-1)?.text).toContain("whose pull request is open");
  });

  it("only reads: it never asks gh or git to change anything", () => {
    const run = world();

    diagnose({ cwd: root, gitHook: active, run });

    for (const line of run.asked) {
      expect(line, line).toMatch(/^gh (--version|auth status|api repos\/\S+ --jq \S+|repo view)/);
      expect(line, line).not.toMatch(/-X|--method|-f |--field/);
    }
  });

  it("says how to install gh, and cannot tell the rest without it", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh --version": new Error("ENOENT") }),
    });

    expect(findings[0]).toEqual({
      verdict: "fix",
      text: "gh is not installed; install it from https://cli.github.com",
    });
    expect(verdicts(findings)).toEqual(["fix", "?", "ok", "?", "?", "ok", "?", "note"]);
  });

  it("says how to sign in when gh is signed out", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh auth status": new Error("not logged in") }),
    });

    expect(findings[0]?.verdict).toBe("fix");
    expect(findings[0]?.text).toContain("gh auth login");
  });

  it("reports a base that disagrees with GitHub, and says what to write", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh api repos/o/r --jq .default_branch": "trunk" }),
    });

    expect(findings[1]).toEqual({
      verdict: "fix",
      text: 'base: ccgh.json says main, GitHub says trunk; set "base": "trunk" and run ccgh init',
    });
  });

  it("reports a base that is not a plain branch name, without asking GitHub about it", async () => {
    await configure({ repository: "o/r", base: "a b" });

    const findings = diagnose({ cwd: root, gitHook: active, run: world() });

    expect(findings[1]?.verdict).toBe("fix");
    expect(findings[1]?.text).toContain("is not a plain branch name");
  });

  it("reports workflows written for another branch than the base", async () => {
    await configure({ repository: "o/r", base: "trunk", action: "Hova25/ccgh-bridge@v1" });

    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh api repos/o/r --jq .default_branch": "trunk" }),
    });

    expect(findings[2]).toEqual({
      verdict: "fix",
      text: "workflows: ccgh-validate.yml triggers on main, base is trunk; run ccgh init",
    });
  });

  it("cannot tell the workflows before init wrote them", async () => {
    await rm(join(root, ".github"), { recursive: true });

    expect(diagnose({ cwd: root, gitHook: active, run: world() })[2]?.verdict).toBe("?");
  });

  it("reports a private action, which uses: cannot reach from another repository", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh api repos/Hova25/ccgh-bridge --jq .visibility": "private" }),
    });

    expect(findings[3]?.verdict).toBe("fix");
    expect(findings[3]?.text).toContain("private");
  });

  it("reports an action ref that does not exist", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({
        "gh api repos/Hova25/ccgh-bridge/commits/v1 --jq .sha": new Error("HTTP 404"),
      }),
    });

    expect(findings[3]?.verdict).toBe("fix");
    expect(findings[3]?.text).toContain("v1 does not exist");
  });

  it("accepts the repository's own action by path", async () => {
    await configure({ repository: "o/r", action: "./" });

    expect(diagnose({ cwd: root, gitHook: active, run: world() })[3]?.verdict).toBe("ok");
  });

  it("refuses to put an action or a repository it cannot parse into a GitHub request", async () => {
    await configure({ repository: "o/../../x", action: "a/b@../../y" });

    const run = world();
    const findings = diagnose({ cwd: root, gitHook: active, run });

    expect(findings[1]?.verdict).toBe("fix");
    expect(findings[3]?.verdict).toBe("fix");
    expect(run.asked.join("\n")).not.toContain("..");
  });

  it("asks GitHub which repository it is when ccgh.json does not say", async () => {
    await configure({});

    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh repo view --json nameWithOwner --jq .nameWithOwner": "o/r" }),
    });

    expect(verdicts(findings)).toEqual(["ok", "ok", "ok", "ok", "ok", "ok", "ok", "note"]);
  });

  it("says which key to add when GitHub cannot tell which repository this is", async () => {
    await configure({});

    const findings = diagnose({ cwd: root, gitHook: active, run: world() });

    expect(verdicts(findings)).toEqual(["ok", "?", "ok", "?", "?", "ok", "?", "note"]);

    for (const finding of [findings[1], findings[3], findings[4]]) {
      expect(finding?.text).toContain('add "repository": "<owner>/<name>" to ccgh.json');
      expect(finding?.text).not.toContain("without gh");
    }
  });

  it("cannot tell the pull request setting without admin rights, and says where it is", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ [permission]: new Error("HTTP 403") }),
    });

    expect(findings[4]?.verdict).toBe("?");
    expect(findings[4]?.text).toContain("Settings > Actions > General");
  });

  it("asks for the setting when it is off", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ [permission]: "false" }),
    });

    expect(findings[4]?.verdict).toBe("fix");
  });

  it("reports a ccgh.json it cannot read rather than guessing around it", async () => {
    await writeFile(join(root, "ccgh.json"), "{ nope", "utf8");

    const findings = diagnose({ cwd: root, gitHook: active, run: world() });

    expect(findings[0]?.verdict).toBe("fix");
    expect(findings[0]?.text).toContain("ccgh.json is not valid JSON");
  });

  it("says the git hooks run when both are active", () => {
    expect(diagnose({ cwd: root, gitHook: active, run: world() })[5]).toEqual({
      verdict: "ok",
      text: "git hooks run before a commit and before a push",
    });
  });

  it("notes each git hook that is missing, and that CI alone checks then, without a fix", () => {
    const withoutPush = diagnose({
      cwd: root,
      gitHook: (name) => (name === "pre-push" ? "absent" : "active"),
      run: world(),
    });
    const withoutEither = diagnose({ cwd: root, gitHook: () => "absent", run: world() });

    expect(withoutPush[5]).toEqual({
      verdict: "note",
      text: "git hooks: nothing runs before a push, so CI alone checks what is pushed",
    });
    expect(withoutEither[5]).toEqual({
      verdict: "note",
      text: "git hooks: nothing runs before a commit, so CI alone checks commits made outside Claude Code; nothing runs before a push, so CI alone checks what is pushed",
    });
  });

  it("cannot tell the git hooks when git cannot say", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: (name) => (name === "pre-commit" ? "unknown" : "active"),
      run: world(),
    });

    expect(findings[5]).toEqual({
      verdict: "?",
      text: "git hooks: cannot tell whether a hook runs before a commit",
    });
  });

  it("reads the hooks of the repository itself when no reader is given", async () => {
    await rm(join(root, ".git"), { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: root, stdio: "pipe" });

    const findings = diagnose({ cwd: root, run: world() });

    expect(findings[5]?.verdict).toBe("note");
    expect(findings[5]?.text).toContain("nothing runs before a commit");
  });

  it("says the base branch requires validate, through its protection or a ruleset", () => {
    const byRuleset = world({ [branchChecks]: "[]", [ruleChecks]: '["validate"]' });

    expect(diagnose({ cwd: root, gitHook: active, run: world() })[6]).toEqual({
      verdict: "ok",
      text: "main requires the validate check",
    });
    expect(diagnose({ cwd: root, gitHook: active, run: byRuleset })[6]?.verdict).toBe("ok");
  });

  it("warns, asks for a ruleset and says what it costs, when no check named validate is required", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ [branchChecks]: '["build"]', [ruleChecks]: '["Validate"]' }),
    });
    const text = findings[6]?.text ?? "";

    expect(findings[6]?.verdict).toBe("warn");
    expect(text).toContain("main does not require the validate check");
    expect(text).toContain("Settings > Rules > Rulesets > New ruleset > New branch ruleset");
    expect(text).toContain('untick "Require branches to be up to date before merging"');
    expect(text).toContain(
      "validate stays pending on a pull request whose last commit is the bridge's",
    );
  });

  it("cannot tell the required check when a read fails and the other requires nothing", () => {
    const failing = world({ [branchChecks]: "[]", [ruleChecks]: new Error("HTTP 403") });
    const garbled = world({ [branchChecks]: "[1]" });
    const enough = world({ [branchChecks]: new Error("HTTP 403"), [ruleChecks]: '["validate"]' });

    expect(diagnose({ cwd: root, gitHook: active, run: failing })[6]?.verdict).toBe("?");
    expect(diagnose({ cwd: root, gitHook: active, run: garbled })[6]?.verdict).toBe("?");
    expect(diagnose({ cwd: root, gitHook: active, run: enough })[6]?.verdict).toBe("ok");
  });

  // A warning is not a breakage: only a fix fails the command, unless --strict asks for more.
  it("exits 1 on a fix, and on a warning only when strict", () => {
    const warned: Finding[] = [
      { verdict: "ok", text: "a" },
      { verdict: "warn", text: "b" },
      { verdict: "note", text: "c" },
    ];

    expect(exitCode({ findings: warned, strict: false })).toBe(0);
    expect(exitCode({ findings: warned, strict: true })).toBe(1);
    expect(exitCode({ findings: [{ verdict: "fix", text: "d" }], strict: false })).toBe(1);
    expect(exitCode({ findings: [{ verdict: "note", text: "e" }], strict: true })).toBe(0);
  });

  it("prints one finding a line, its verdict in a column", () => {
    expect(
      report([
        { verdict: "ok", text: "a" },
        { verdict: "?", text: "b" },
      ]),
    ).toBe("ok    a\n?     b\n");
  });
});
```

`world({ [ruleChecks]: '["Validate"]' })` is there on purpose: GitHub compares check names
exactly, so a case-insensitive match would report a requirement that does not exist.

- [ ] **Run it to verify it fails**

```bash
bun test src/commands/doctor.test.ts
```

Expected: FAIL. The file does not load, since `doctor.ts` exports no `exitCode` yet; behind
that, the two findings do not exist and every verdict list is two short. `bun run typecheck`
also refuses `exitCode`, and `gitHook`, which `diagnose` does not take.

- [ ] **Write the implementation**

In `src/commands/doctor.ts`, import the reader beside the other imports:

```ts
import { gitHookState, type HookState } from "../git-hooks";
```

Add, before `const approvalNote`:

```ts
type HookName = "pre-commit" | "pre-push";
type GitHook = (name: HookName) => HookState;

const moments: Array<{ name: HookName; when: string; left: string }> = [
  {
    name: "pre-commit",
    when: "before a commit",
    left: "CI alone checks commits made outside Claude Code",
  },
  { name: "pre-push", when: "before a push", left: "CI alone checks what is pushed" },
];

// No fix: the git hooks spare a developer a round trip to CI, and CI is the gate.
const gitHooksFinding = (gitHook: GitHook): Finding => {
  const states = moments.map((moment) => ({ ...moment, state: gitHook(moment.name) }));

  if (states.every(({ state }) => state === "active")) {
    return { verdict: "ok", text: "git hooks run before a commit and before a push" };
  }

  const parts = states.flatMap(({ state, when, left }) => {
    if (state === "absent") return [`nothing runs ${when}, so ${left}`];
    if (state === "unknown") return [`cannot tell whether a hook runs ${when}`];
    return [];
  });

  return {
    verdict: states.some(({ state }) => state === "absent") ? "note" : "?",
    text: `git hooks: ${parts.join("; ")}`,
  };
};

const rulesetSetting =
  'Settings > Rules > Rulesets > New ruleset > New branch ruleset: name it; Enforcement Active; target the default branch; Require status checks to pass before merging, add "validate" from GitHub Actions, untick "Require branches to be up to date before merging"; keep Block force pushes and Restrict deletions';
const pendingCost =
  "while the bridge commits with GITHUB_TOKEN, validate stays pending on a pull request whose last commit is the bridge's until someone approves its runs in the Actions tab";
// jq keeps only the names of the required checks, so each answer is a list of strings.
const protectionChecks =
  "[.protection.required_status_checks|(.contexts//[])[],((.checks//[])[]|.context)]";
const rulesetChecks =
  '[.[]|select(.type=="required_status_checks")|(.parameters.required_status_checks//[])[].context]';

const namesIn = (answer: string | null): string[] | null => {
  if (answer === null) return null;

  try {
    const parsed: unknown = JSON.parse(answer);

    return Array.isArray(parsed) && parsed.every((name) => typeof name === "string")
      ? parsed
      : null;
  } catch {
    return null;
  }
};

const requiredCheckFinding = ({
  run,
  cwd,
  repository,
  base,
}: {
  run: Run;
  cwd: string;
  repository: string;
  base: string;
}): Finding => {
  const answers = [
    ask({
      run,
      cwd,
      args: ["api", `repos/${repository}/branches/${base}`, "--jq", protectionChecks],
    }),
    ask({
      run,
      cwd,
      args: [
        "api",
        `repos/${repository}/rules/branches/${base}?per_page=100`,
        "--jq",
        rulesetChecks,
      ],
    }),
  ].map(namesIn);

  if (answers.some((names) => names?.includes("validate"))) {
    return { verdict: "ok", text: `${base} requires the validate check` };
  }

  if (answers.includes(null)) {
    return { verdict: "?", text: `required check: cannot read ${base}'s protection and rulesets` };
  }

  // A warning, not a fix: a repository that worked before this check existed keeps exiting 0.
  return {
    verdict: "warn",
    text: `${base} does not require the validate check, so a pull request can merge before it passes; ${rulesetSetting}; ${pendingCost}`,
  };
};
```

`base` and `repository` enter an API path only after `isBranchName` and `isRepository` have
accepted them, as the existing findings do; `ask` runs `gh` without a shell.

`diagnose` takes the reader:

```ts
export const diagnose = ({
  cwd,
  run,
  gitHook,
}: {
  cwd: string;
  run: Run;
  gitHook?: GitHook;
}): Finding[] => {
```

and its list gains, between the pull request finding and `approvalNote`:

```ts
    gitHooksFinding(gitHook ?? ((name) => gitHookState({ directory: root, name }))),
    unparsed ??
      (base === null
        ? unknown({ subject: "required check", why: "cannot tell while base is refused" })
        : repository
          ? requiredCheckFinding({ run, cwd: root, repository, base })
          : unknown({ subject: "required check", why })),
```

The verdicts gain `warn`:

```ts
export type Finding = { verdict: "ok" | "fix" | "warn" | "?" | "note"; text: string };
```

and `run` reads `--strict` and leaves the exit code to `exitCode`:

```ts
export const exitCode = ({ findings, strict }: { findings: Finding[]; strict: boolean }): number =>
  findings.some(({ verdict }) => verdict === "fix" || (strict && verdict === "warn")) ? 1 : 0;

export const run = async ({ argv, cwd }: { argv: string[]; cwd: string }): Promise<number> => {
  const findings = diagnose({ cwd, run: shellRun });

  process.stdout.write(report(findings));

  return exitCode({ findings, strict: argv.includes("--strict") });
};
```

In `bin/ccgh`, the usage line becomes `"  ccgh doctor [--strict]",`.

In `README.md`, the `ccgh doctor` paragraph becomes:

```markdown
`ccgh doctor` reports, without changing anything, what an adopted repository depends on:
whether `gh` is installed and signed in, whether `base` matches the default branch on GitHub
and the generated workflows, whether the action can be reached, whether Actions may open pull
requests, which only an admin can read, whether git hooks run before a commit and before a
push, and whether the base branch requires the `validate` check. Each line starts with `ok`,
`fix`, `warn`, `?` or `note`, and it exits non-zero when something needs fixing. A base branch
that requires no `validate` is a `warn`: until a ruleset requires it, a pull request can merge
before `validate` passes, but the repository works as it did, so `ccgh doctor` still exits 0.
`ccgh doctor --strict` exits 1 on a `warn` too, for a check that must fail on it.
`ccgh init` prints the same report when it finishes, without changing its own exit code;
`--no-doctor` skips it.

The ruleset it asks for requires `validate` from GitHub Actions on the default branch, without
requiring the branch to be up to date. It has a cost: while the bridge commits with
`GITHUB_TOKEN`, `validate` stays pending on a pull request whose last commit is the bridge's
until someone approves its runs in the Actions tab. Missing git hooks are a `note`, never a
`fix`: commits made without them are still checked by CI.
```

- [ ] **Run the tests to verify they pass**

```bash
bun test src/commands/doctor.test.ts
bun run verify
bun bin/ccgh doctor
```

Expected: PASS, 26 tests. These mutations are each caught by a named test: a case-insensitive
match on the check's name, the ruleset read without `?per_page=100`, and an absent hook
reported as `?`; the finding back to `fix`, *warns, asks for a ruleset*; `--strict` ignored, or
a `warn` failing without it, *exits 1 on a fix, and on a warning only when strict*. In this
repository, until the ruleset exists, `bun bin/ccgh doctor` shows
`warn  main does not require the validate check…` and exits 0, and
`bun bin/ccgh doctor --strict` exits 1. Measured on 20 December 2026:
`gh api repos/Hova25/ccgh-bridge/branches/main` answers `"protected": false` with no required
check, and the rules of `main` are `[]`. The two jq expressions were run against public
repositories that require checks: `cli/cli`'s protection and `github/docs`'s ruleset both
answer a list of names.

- [ ] **Commit**

```bash
git add src/commands/doctor.ts src/commands/doctor.test.ts bin/ccgh README.md
git commit -m "Report the git hooks and whether the base branch requires validate"
```
