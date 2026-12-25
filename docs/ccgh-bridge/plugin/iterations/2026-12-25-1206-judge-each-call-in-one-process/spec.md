---
title: Judge each call in one process
status: shipped
depends_on: []
impacts: []
validated_by: unknown
validated_at: 2026-12-25T17:25:08.905Z
launched_by: unknown
launched_at: 2026-12-25T19:02:57.941Z
launched_tasks:
  - tasks/01-judge-a-call-with-every-rule.md
  - tasks/02-refuse-what-could-not-be-judged.md
---

# Judge each call in one process

## Problem

Two things are wrong with the way the hooks are started.

- **A hook that cannot answer lets the call through.** Tried on Claude Code 2.1.318: when the hook's
  script is missing, or when it exceeds its time limit, the command runs. A guard that is silent when
  it breaks is worse than none, because it is believed.
- **Eight processes start for each command, and three for each write.** On the machine measured, a
  plain `ls` waits 163 ms and costs 1.36 s of processor time. One process brings that to 83 ms and
  0.11 s.

## Goals

- One process judges a call, whatever the number of rules.
- A hook that crashes, cannot start or exceeds its time limit refuses the call and says why.
- Without Bun, ccgh lets Claude work, and the user is told at the start of each session that ccgh
  cannot run and how to install Bun.
- Every rule decides exactly what it decides today.
- When several quick rules refuse, all their reasons are given at once.

## Non-goals

- A generated file, Node, or a program that stays running: the brainstorm says why.
- Changing a rule, adding one, or letting a repository choose its rules.
- Changing the hook that formats after a write. The write has already happened, so it can refuse
  nothing.
- Making the git hooks of this repository faster.

## Contract

**`hooks/hooks.json`.** `PreToolUse` holds one matcher, `Bash|PowerShell|Write|Edit`, with one hook:

```json
{
  "type": "command",
  "command": "set \\\"; command -v bun >/dev/null 2>&1 || exit 0; set \\\"; bun \"${CLAUDE_PLUGIN_ROOT}/hooks/run.ts\"; exit $LASTEXITCODE",
  "timeout": 1800,
  "onFailure": "block"
}
```

sh runs the guard between the two `set`, and its `exit` returns what `bun` answered. PowerShell, which
Claude Code uses on Windows without Git Bash, reads the guard as one string; when Bun is missing it has
no exit code to return, and ends with 0.

`SessionStart` and `PostToolUse` keep their hooks.

**`hooks/run.ts`** takes no rule name. It imports the rest while running, so that code that cannot be
loaded is refused with a reason, which names the plugin's directory, `bun install`, and
`claude plugin disable ccgh@ccgh-bridge`.

**`hooks/answer.ts`** turns the text of a call into a verdict, and **`hooks/judge.ts`** holds the table
of the rules of each tool, in the order they are asked:

- `Bash` and `PowerShell`: `protect-main-branch`, `enforce-iteration-isolation`, `require-a-home`,
  `enforce-language`, `refuse-bash-writes-to-content`, `refuse-hook-bypass`,
  `require-decision-notice`, then `check-staged-files`.
- `Write` and `Edit`: `protect-generated-frontmatter`, `enforce-language`, `require-decision-notice`.

A tool the table does not know is refused: it means that `hooks.json` and the table disagree.

**The answer.**

- One or more quick rules refuse: exit 2, their reasons separated by an empty line.
- Only `check-staged-files` refuses: exit 2 with its reason. It is asked last, and only when no other
  rule refused.
- No rule refuses and `require-decision-notice` asks: the question, as today. A refusal wins over a
  question, which is also what Claude Code does with two hooks.
- Nothing to say: exit 0 and no output.

**Each question about the repository is asked once** for each directory: branch, staged files, content
directory, root and configuration. Nothing is kept from one call to the next.

**`hooks/require-bun.sh`** says that ccgh cannot run without Bun, its hooks and its commands alike,
where it says today that the hooks are not running. The two causes it tells apart, and the install
commands, do not change.

**What is documented.** The README says what happens when the hook fails, how long it may take, and that
this needs Claude Code 2.1.295 or later.

## Failure modes

- **A rule throws.** The call is refused with the name of the rule and the error. The other quick
  rules are still asked, so that their reasons are not lost. Rules that break in the same words, as they
  all do on a `ccgh.json` that cannot be read, are named together and the error is given once.
- **The input is not JSON.** Refused, as today.
- **The hook's code cannot be loaded**, for example because a package is missing. Refused, with the two
  commands that repair the plugin or turn it off.
- **The hook crashes in a way it cannot catch.** Claude Code refuses the call and shows the error.
- **`check` lasts more than thirty minutes.** The commit is refused, saying that the hook timed out.
  Today a `check` of more than ten minutes lets the commit through unjudged.
- **Bun is missing.** Nothing is judged and nothing is refused; the session said so when it started.
- **Claude Code older than 2.1.295.** Its documentation does not say what it does with the new field.
  The version tried ignores a field it does not know; if older ones do too, a failing hook lets the
  call through, as today.

## Risks

- **A mistake in the hook now blocks every command and every write**, where it used to disable one rule
  without a word. That is the intended direction. The entry point is a few lines long, its reason gives
  the way out, and the user types it in a terminal, since Claude cannot.
- **The command line is unusual**, and someone may want to tidy it. A test runs it through sh, and on
  Windows through PowerShell too, with Bun missing and with Bun answering 0, 1, 2 and 7.
- **On Windows without Git Bash, the check at the start of a session does not run**, because it is
  written in sh. With neither Git Bash nor Bun, ccgh therefore steps aside and only Claude Code's own
  error says so. ccgh needs git, which Git for Windows installs together with that shell.
- **Rules that share a process could influence each other.** They are functions of the call and of what
  they may ask, and none keeps anything. A test runs the same calls through each rule alone and
  through all of them, and compares. While this was written, a prototype was also compared with the
  hooks of today on 128 calls in eight repositories: every verdict and every reason was the same.
- **The measurements come from one machine.** The gain in processes started holds everywhere; the
  milliseconds do not.

## Tests this changes

The tests that start `run.ts` with the name of a rule, and those that read the names in `hooks.json`,
describe the wiring this replaces. They are rewritten to ask the same of the new wiring: every rule that
exists is in the table, the tools a rule watches are the ones it watches today, and the message about
Bun says that ccgh cannot run. None is removed without its replacement.

One asks for less than its name said. "Leaves a tool call that commits nothing alone" asked a single
rule about a session whose directory is gone; two other rules already refuse such a call, for want of a
repository. It now asks that the reason does not speak of a commit.

## Open questions

None blocking.
