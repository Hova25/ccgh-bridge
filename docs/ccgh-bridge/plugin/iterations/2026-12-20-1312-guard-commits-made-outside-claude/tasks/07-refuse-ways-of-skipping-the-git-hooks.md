---
title: Refuse ways of skipping the git hooks
order: 7
issue: 213
github:
  state: closed
  pr: 221
  merged_at: 2026-12-20T20:52:18Z
  synced_at: 2026-12-20T21:15:42.452Z
---

# Refuse ways of skipping the git hooks

A new Claude hook rule, `refuse-hook-bypass`, refuses the obvious ways of skipping the git hooks
of task 4, whether or not they are active. Claude's own commits run `check` whatever the git
hooks do (task 5); this rule keeps Claude from skipping, by mistake, the hooks that guard
people's commits and pushes, Claude's pushes included. It refuses four forms, and only those:

- `--no-verify`, and the prefixes git accepts for it, as an option of any git command but the
  searches (`grep`, `log`, `show`, `shortlog`, `rev-list`, `reflog`, `blame`), whose patterns may
  be anything;
- `-n` in a short-option word of `git commit`;
- an assignment to `HUSKY`: a prefix, `env HUSKY=…`, `export`, `declare` and the other
  declarers, and PowerShell's `$env:HUSKY =`;
- `git -c core.hooksPath=…`.

The rule guards against Claude's mistakes, not against a Claude that means to get round it, and
the spec's threat model says why it stops there: every other way of skipping a hook, from
`git config core.hooksPath` to an alias, another `HOME` or a write into `.git`, is a form Claude
does not reach for by mistake, and reading them all from command text is a race no hook wins. CI
and the protection of `main` are the gate.

It reads commands as shell words, through task 1's reader, behind keywords, groups and the
commands that run another (`env`, `timeout`, `xargs`, `sudo`…), in every text `textsRunBy` finds
the shell runs: substitutions, `sh -c` strings, `eval`, `pwsh -Command`, `cmd /c`, heredocs fed
to a shell. A PowerShell command has its here-strings set aside and its backslashes read as
slashes. So `git commit -m "Refuse --no-verify and HUSKY=0"`, a heredoc commit message, a
here-string message with apostrophes, a message that quotes `$(git commit --no-verify)` in
single quotes, `rg -- --no-verify hooks/`, `git log --grep=--no-verify`,
`git config --get core.hooksPath`, `git -c core.autocrlf=false commit`, `git push -n` and
`git log -n 5` all pass. Each refusal names the form it saw and says why.

**Files**

- Create: `hooks/rules/refuse-hook-bypass.ts`
- Modify: `hooks/run.ts`, `hooks/hooks.json`, `CLAUDE.md`, `README.md`
- Test: `hooks/rules/refuse-hook-bypass.test.ts` (new), `tests/plugin.test.ts`

**Interfaces**

- Consumes: `commandsOf`, `commandOf`, `gitOf`, `textsRunBy` and `withoutHereStrings` from
  `hooks/shell-words.ts`, task 1; `HUSKY` and the hooks of task 4.
- Produces: the rule `refuse-hook-bypass`, registered in `hooks/run.ts` and, in
  `hooks/hooks.json`, under `Bash|PowerShell`. It reads no file and asks nothing of `Context`.

- [ ] **Write the failing test**

`hooks/rules/refuse-hook-bypass.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import type { HookInput } from "../context";
import { fake } from "../fake-context";
import { decide } from "./refuse-hook-bypass";

const bash = (command: string): HookInput => ({ tool_name: "Bash", tool_input: { command } });
const powerShell = (command: string): HookInput => ({
  tool_name: "PowerShell",
  tool_input: { command },
});

const verdict = (input: HookInput) => decide({ input, context: fake({}) });

describe("refuse-hook-bypass", () => {
  it("refuses --no-verify, and the prefixes git accepts for it, on any git command", () => {
    for (const command of [
      "git commit -m x --no-verify",
      "git push --no-verify",
      "git merge --no-veri feature",
      "git commit --no-verif -m x",
      "git -C ../worktrees/fix commit --no-verify",
      'cd ../worktrees/fix && git add . && git commit -m "x" --no-verify',
      "rtk git push --no-verify origin main",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing --no-ver");
    }
  });

  it("refuses -n in a short-option word of git commit, up to a letter that takes a value", () => {
    for (const command of ["git commit -n -m x", "git commit -nm x", "git commit -an"]) {
      expect(verdict(bash(command)), command).toContain("-n is --no-verify");
    }

    for (const command of [
      "git commit -uno -m x",
      "git commit -mn",
      "git commit -m -n",
      "git commit -S --amend",
    ]) {
      expect(verdict(bash(command)), command).toBeNull();
    }
  });

  it("refuses an assignment to HUSKY, whatever its value", () => {
    for (const command of [
      "HUSKY=0 git commit -m x",
      "export HUSKY=0",
      "env HUSKY=0 git commit -m x",
      "declare -x HUSKY=0",
      "HUSKY=",
    ]) {
      expect(verdict(bash(command)), command).toContain("setting HUSKY");
    }

    for (const command of ['$env:HUSKY = "0"', '$env:HUSKY="0"; git commit -m x']) {
      expect(verdict(powerShell(command)), command).toContain("setting HUSKY");
    }
  });

  it("refuses core.hooksPath given to git with -c, in any case", () => {
    for (const command of [
      "git -c core.hooksPath=/dev/null commit -m x",
      "git -c core.hookspath= push",
    ]) {
      expect(verdict(bash(command)), command).toContain("core.hooksPath decides");
    }
  });

  it("refuses a skip behind a shell keyword, a group, or a command that runs another", () => {
    for (const command of [
      "{ git commit -n -m x; }",
      "if git commit -n -m x; then echo done; fi",
      "! git commit --no-verify -m x",
      "timeout 60 git push --no-verify",
      "xargs -n 1 git commit -n",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }
  });

  it("refuses a skip inside text the shell runs: substitutions, -c strings, eval", () => {
    for (const command of [
      "x=$(git commit --no-verify -m y)",
      "echo `git push --no-verify`",
      'sh -c "cd . && git commit --no-verify -m x"',
      "bash -lc 'true; HUSKY=0 git commit -m x'",
      "eval git push --no-verify",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }

    expect(verdict(powerShell("pwsh -Command 'git push --no-verify'"))).toContain("Refusing");
  });

  it("lets through what only names them: messages, searches, reads, and other options", () => {
    for (const command of [
      'git commit -m "Refuse --no-verify and HUSKY=0"',
      "git commit -m x -m '--no-verify is refused'",
      "git commit -m --no-verify",
      "git tag -a v1 -m --no-verify",
      ["cat > message.txt <<'EOF'", "git push --no-verify is refused", "EOF"].join("\n"),
      [
        `git commit -m "$(cat <<'EOF'`,
        "Refuse git push --no-verify, HUSKY=0 and git -c core.hooksPath=x",
        "EOF",
        `)"`,
      ].join("\n"),
      "git commit -m 'Explain $(git commit --no-verify)'",
      "rg -- --no-verify hooks/",
      "git log --grep=--no-verify",
      "git grep -n -e --no-verify",
      "git config --get core.hooksPath",
      "git -c core.autocrlf=false commit -m x",
      "git push -n",
      "git log -n 5",
      "echo HUSKY=0",
      "git status # --no-verify",
    ]) {
      expect(verdict(bash(command)), command).toBeNull();
    }

    for (const command of [
      ["git commit -m @'", "The rule doesn't refuse a message about --no-verify", "'@"].join("\n"),
      ['git commit -m @"', "It isn't HUSKY=0 that runs", '"@'].join("\n"),
      "$env:HUSKY",
      "git commit -m 'it''s about --no-verify'",
    ]) {
      expect(verdict(powerShell(command)), command).toBeNull();
    }
  });

  it("names the form it saw and says why", () => {
    const refusal = verdict(bash("git push --no-verify")) ?? "";

    expect(refusal).toContain("Refusing --no-verify: it skips the git hooks");
    expect(refusal).toContain("CI runs the same checks");
  });
});
```

The cases that pass are what hold the reading honest: `git commit -m --no-verify` and
`git tag -a v1 -m --no-verify` keep the suite failing when the values of `-m` are read as
options, the heredoc message when heredoc bodies are read back in, the single-quoted
`$(git commit --no-verify)` when single quotes stop being literal, and the PowerShell
here-strings when they are left in.

In `tests/plugin.test.ts`, inside `describe("the hook wiring", …)`, before
`it("names a command that resolves to a file", …)`:

```ts
  it("refuses a skipped git hook from the shell tools", async () => {
    const parsed = JSON.parse(await readFile(join(root, "hooks/hooks.json"), "utf8"));
    const matchers = (
      parsed.hooks.PreToolUse as Array<{ matcher: string; hooks: Array<{ command: string }> }>
    )
      .filter(({ hooks }) => hooks.some(({ command }) => command.endsWith(" refuse-hook-bypass")))
      .map(({ matcher }) => matcher);

    expect(matchers).toEqual(["Bash|PowerShell"]);
  });
```

- [ ] **Run it to verify it fails**

```bash
bun test hooks/rules/refuse-hook-bypass.test.ts tests/plugin.test.ts
```

Expected: FAIL. The rule does not exist, and the plugin test *refuses a skipped git hook from
the shell tools* finds no registration. Once the rule file exists, *registers every rule that
exists* fails as well, until the rule is registered.

- [ ] **Write the implementation**

`hooks/rules/refuse-hook-bypass.ts`:

```ts
import type { Decide } from "../context";
import { commandOf, commandsOf, gitOf, textsRunBy, withoutHereStrings } from "../shell-words";

type Finding = { form: string; why: string };

const declarers = new Set(["export", "set", "declare", "typeset", "local", "readonly"]);
const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=/;
const noVerify = /^--no-veri(?:fy?)?$/;
const hooksPath = /^core\.hookspath=/i;
const messageOptions = new Set(["-m", "--message", "-F", "--file"]);
// Letters of a `git commit` short-option word that take the rest of the word or the next word as
// their value, so an `n` after them is part of a value; the attached ones never take the next.
const valueLetters = new Set(["m", "F", "c", "C", "t", "U"]);
const attachedValueLetters = new Set(["S", "u"]);
// They run no hook, and their patterns may be anything, `--no-verify` included.
const searches = new Set(["grep", "log", "show", "shortlog", "rev-list", "reflog", "blame"]);

const skipping = "it skips the git hooks that check every commit and push made from this clone";
const settingHusky: Finding = {
  form: "setting HUSKY",
  why: "Husky runs no hook when HUSKY is 0, and any value of it is refused",
};

const setsHusky = ({ variables, command }: ReturnType<typeof commandOf>): boolean => {
  const [name = "", ...rest] = command;
  const powerShell = /^\$\{?env:HUSKY\}?(.*)$/i.exec(name);

  return (
    variables.some((variable) => variable.toUpperCase() === "HUSKY") ||
    (declarers.has(name.toLowerCase()) &&
      rest.some((word) => assignment.exec(word)?.[1]?.toUpperCase() === "HUSKY")) ||
    (powerShell !== null && ((powerShell[1] ?? "").includes("=") || /^=/.test(rest[0] ?? "")))
  );
};

const commitShortOption = (word: string): boolean => {
  for (const letter of word.slice(1)) {
    if (letter === "n") return true;
    if (valueLetters.has(letter) || attachedValueLetters.has(letter)) return false;
  }

  return false;
};

const gitFindings = ({ options, subcommand, rest }: NonNullable<ReturnType<typeof gitOf>>) => {
  const findings: Finding[] = options
    .filter(({ name, value }) => name === "-c" && hooksPath.test(value))
    .map(({ value }) => ({
      form: `git -c ${value}`,
      why: "core.hooksPath decides which hooks git runs",
    }));

  if (searches.has(subcommand)) return findings;

  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] as string;

    if (word === "--") break;
    if (messageOptions.has(word)) {
      index += 1;
    } else if (noVerify.test(word)) {
      findings.push({ form: word, why: skipping });
    } else if (subcommand === "commit" && /^-[^-]/.test(word)) {
      if (commitShortOption(word)) {
        findings.push({ form: `git commit ${word}`, why: `-n is --no-verify, so ${skipping}` });
      }
      if (valueLetters.has(word.at(-1) as string)) index += 1;
    }
  }

  return findings;
};

const findingsOf = (text: string): Finding[] =>
  commandsOf(text).flatMap((words) => {
    const read = commandOf(words);
    const git = gitOf(read.command);

    return [...(setsHusky(read) ? [settingHusky] : []), ...(git ? gitFindings(git) : [])];
  });

// The obvious ways of skipping the git hooks, which Claude may reach for by mistake. A determined
// skip is out of reach of a hook that reads command text; CI and the protection of main are the
// gate.
export const decide: Decide = ({ input }) => {
  const command = input.tool_input?.command;

  if (typeof command !== "string") return null;

  // PowerShell spells paths with backslashes, which the shell reading would take for escapes.
  const text =
    input.tool_name === "PowerShell" ? withoutHereStrings(command).replaceAll("\\", "/") : command;
  const [found] = textsRunBy(text).flatMap(findingsOf);

  if (!found) return null;

  return [
    `Refusing ${found.form}: ${found.why}.`,
    "Fix what the git hooks report instead; CI runs the same checks on every pull request.",
  ].join("\n");
};
```

In `hooks/run.ts`, import the rule beside the others and add it to `rules`:

```ts
import { decide as refuseHookBypass } from "./rules/refuse-hook-bypass";
```

```ts
  "refuse-hook-bypass": refuseHookBypass,
```

In `hooks/hooks.json`, append this entry to the `hooks` list of the `Bash|PowerShell` matcher of
`PreToolUse`:

```json
          {
            "type": "command",
            "command": "bun \"${CLAUDE_PLUGIN_ROOT}/hooks/run.ts\" refuse-hook-bypass"
          }
```

In `CLAUDE.md`, section *Checks*, the bullet task 5 wrote on the Claude commit hook becomes:

```markdown
- The Claude commit hook runs `check` from `ccgh.json` before each of Claude's commits, whatever
  git hooks the clone has, and another Claude hook refuses the obvious ways of skipping them.
```

In `README.md`, the opening list's entry becomes:

```markdown
- **Nine hook rules** that refuse what the workflow forbids: committing on `main`, writing a
  generated field by hand, landing code that belongs to no iteration, skipping the git hooks.
```

and the first bullet of *What checks what*:

```markdown
- **The Claude hooks** run inside Claude Code, before each tool call. They refuse what the
  workflow forbids, and before each of Claude's commits they run the commands of `check` in
  `ccgh.json`, whatever git hooks the clone has. They also refuse the obvious ways of skipping
  the git hooks, so that Claude does not skip them by mistake: `--no-verify`, `git commit -n`,
  setting `HUSKY`, and `git -c core.hooksPath=`.
```

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks tests/plugin.test.ts
bun run verify
```

Expected: PASS, the eight tests of the rule among them. Each of these mutations fails a test:

- reading the heredoc bodies back in, single quotes as live text, the values of `-m` as options,
  or the searches as commands that run hooks: *lets through what only names them*;
- leaving here-strings in: the same test;
- `textsRunBy` reading no deeper than the text itself: *refuses a skip inside text the shell
  runs*;
- dropping `commandOf`, so keywords and wrappers hide the command: *refuses a skip behind a shell
  keyword*;
- dropping the `-c core.hooksPath` finding: *refuses core.hooksPath given to git with -c*;
- dropping the declarers, or PowerShell's `$env:`: *refuses an assignment to HUSKY*;
- dropping the `n` of `commitShortOption`: *refuses -n in a short-option word of git commit*.

- [ ] **Commit**

```bash
git add hooks/rules/refuse-hook-bypass.ts hooks/rules/refuse-hook-bypass.test.ts hooks/run.ts hooks/hooks.json tests/plugin.test.ts CLAUDE.md README.md
git commit -m "Refuse the obvious ways of skipping the git hooks"
```
