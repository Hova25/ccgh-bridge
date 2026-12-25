---
title: Judge each call in one process
status: draft
depends_on: []
impacts: []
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
  "command": "command -v bun >/dev/null 2>&1 || exit 0; bun \"${CLAUDE_PLUGIN_ROOT}/hooks/run.ts\"",
  "onFailure": "block"
}
```

`SessionStart` and `PostToolUse` keep their hooks.

**`hooks/run.ts`** takes no rule name. A table gives the rules of each tool, in the order they are
asked:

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

**What is documented.** The README says what happens when a hook fails, that this needs Claude Code
2.1.295 or later, and that on Windows the hooks need the shell Git for Windows installs.

## Failure modes

- **A rule throws.** The call is refused with the name of the rule and the error. The other quick
  rules are still asked, so that their reasons are not lost.
- **The input is not JSON.** Refused, as today.
- **The hook crashes or cannot start although Bun is there.** Claude Code refuses the call and shows
  the error.
- **`check` lasts more than ten minutes**, Claude Code's default limit. Today the commit goes through
  unchecked; it will be refused, saying that the hook timed out. The way out is a shorter `check` in
  `ccgh.json`.
- **Bun is missing.** Nothing is judged and nothing is refused; the session said so when it started.
- **Claude Code older than 2.1.295.** Its documentation does not say what it does with the new field.
  The version tried ignores a field it does not know; if older ones do too, a failing hook lets the
  call through, as today.

## Risks

- **A mistake in `run.ts` now blocks every command and every write**, where it used to disable one rule
  without a word. That is the intended direction, and the reason has to be readable. The way out is to
  disable the plugin.
- **On Windows without Git Bash, Claude Code starts hooks with PowerShell**, which does not read
  `||` in its 5.1 version. Every guarded call would then be refused. ccgh needs git, and Git for
  Windows installs the shell, so this is expected to be rare; it was not tried.
- **Rules that share a process could influence each other.** They are functions of the call and of what
  they may ask, and none keeps anything. A test runs the same calls through each rule alone and
  through all of them, and compares.
- **The measurements come from one machine.** The gain in processes started holds everywhere; the
  milliseconds do not.

## Tests this changes

The tests that start `run.ts` with the name of a rule, and those that read the names in `hooks.json`,
describe the wiring this replaces. They are rewritten to ask the same of the new wiring: every rule that
exists is in the table, the tools a rule watches are the ones it watches today, and the message about
Bun says that ccgh cannot run. None is removed without its replacement.

## Open questions

None blocking.
