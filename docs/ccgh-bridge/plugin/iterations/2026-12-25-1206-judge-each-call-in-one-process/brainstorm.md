---
title: Judge each call in one process
date: 2026-12-25
participants:
  - tropi83
  - claude
---

# Judge each call in one process

## What prompted this

Each command Claude runs starts eight Bun processes, one for each rule, and each write starts three.
Item 9 of decision 002 asked for a study of how the hooks are run; a first one, on 2026-12-23,
suggested one file and one process. Measuring again before designing showed a second problem, which
matters more: a hook that cannot answer lets the call through.

## What was measured

On 2026-12-25, on Windows, 16 cores, medians of twelve runs. The commit is one without `check`.

| | `ls` | commit | write | processor time for `ls` |
| --- | --- | --- | --- | --- |
| One process for each rule, today | 163 ms | 226 ms | 91 ms | 1359 ms |
| One process, the sources, Bun | 83 ms | 245 ms | 79 ms | 109 ms |
| One process, one generated file, Bun | 62 ms | 230 ms | 61 ms | 63 ms |
| One process, one generated file, Node | 248 ms | 418 ms | 246 ms | 141 ms |

- Almost all the gain comes from the single process, and little from the single file.
- A commit gains nothing by itself, because the rules then ask git the same questions one after the
  other. Asking each question once brought the generated file from 230 to 175 ms.
- Node alone, running nothing, took 200 to 325 ms to start on that machine. The study two days before
  had measured 79 ms for the whole hook under Node. The difference is not explained.

What Claude Code 2.1.318 does with a hook that fails was tried with throwaway plugins and a stand-in
for the model:

| The hook | Without `onFailure` | With `"onFailure": "block"` |
| --- | --- | --- |
| Its script is missing | the command ran | refused, with the error |
| It exceeds its `timeout` | the command ran | refused, saying that it timed out |
| It crashes | not tried | refused, with the error |

A field Claude Code does not know was ignored, and the hook still refused.

## Decision: one process, run from the sources

- **A. One process, from the TypeScript sources, under Bun.** Nothing generated to keep up to date.
  Bun stays required. Chosen by tropi83.
- **B. The same, bundled into one generated file.** Some 20 ms less, and the hooks no longer need the
  plugin's installed packages. The price is a file of 217 KB to regenerate at each change, and a check
  in CI that it was. Not now: A does not prevent it, and a light plugin may want it.
- **C. One generated file that Node or Bun runs.** The hooks would stop needing Bun, but the `ccgh`
  command would not, and with Node each call would be slower than today on the machine measured.
  Rejected. This reverses the advice of 2026-12-23.
- **A program that stays running and answers over HTTP.** It would answer fastest, and it has to be
  started, kept alive, updated and stopped on three systems. Not worth it for 80 ms. Rejected.

## Decision: a hook that fails refuses

One process for every rule means that one failure silences them all. `"onFailure": "block"` turns that
into a refusal that gives the reason. Without it, one process would be less safe than eight.

## Decision: without Bun, ccgh does nothing and says so

- **Refuse every call.** What `onFailure` does by itself when Bun is missing. Claude could not run a
  single command, not even the one that installs Bun. Rejected.
- **Let the calls through and say it.** Chosen by tropi83: without Bun, ccgh simply cannot run, and the
  user has to be told. The check at the start of each session already says that the hooks are not
  running; it will say it of ccgh as a whole.

The hook therefore looks for Bun before starting it. Bun missing is let through; Bun present and
failing is refused.

## Decision: one command line that sh and PowerShell both read

Claude Code starts a hook with sh, or with PowerShell on a Windows without Git Bash, which it no longer
requires. The usual way to look for Bun, `command -v bun || exit 0`, does not parse in PowerShell 5.1:
every command would have been refused there.

- **Ask for Git Bash in the README.** Nobody reads it before being blocked. Rejected.
- **One hook for each shell.** Both would start on every system, and the wrong one would fail. Rejected.
- **A line both read.** Chosen. Its guard sits between two `set \"`: sh runs it, and PowerShell takes it
  for one string and goes on. It is unusual to look at, so a test runs it through both shells.

Tried in Claude Code 2.1.318 with each shell: allowed, refused, asked, crashed and Bun missing gave the
expected answer ten times out of ten.

## Decision: a broken plugin says how to get out

A hook that refuses everything also refuses the command that would repair it. The entry point is
therefore kept to a few lines that import the rest, and when that fails, for example because a package is
missing after an update, its reason gives the command that repairs the plugin and the one that turns it
off. Letting calls through when the plugin is broken was rejected: it is the silence this iteration
removes.

## Decision: thirty minutes rather than ten

Refusing on a time limit makes the limit matter: a `check` of eleven minutes, which today goes through
unjudged, would make every commit impossible. The hook asks for thirty minutes. No limit at all was
rejected, because a `check` that hangs would hold the session for ever.

## Decision: the quick rules first

`check` may take minutes, and the other rules take milliseconds. When one of them refuses the commit,
running `check` changes nothing, so it runs last, and only when nothing else refused. The refusals of
the quick rules are all given at once, so that they can be repaired in one go.

## Not settled here

- One generated file, option B, until something other than 20 ms asks for it.
- Which rules a light plugin would carry. The table of rules this iteration introduces is where such a
  choice would be made.
- Why Node starts slowly on the machine measured.
