---
title: Say when Windows refuses a program
date: 2026-12-24
issue: null
pr: null
---

# Say when Windows refuses a program

On Windows, Smart App Control refuses an unsigned program it does not know yet, such as the launchers
Bun writes in `node_modules/.bin`; Biome's own program is not signed either. ccgh then passed on what
the tool printed as it died: `bun: unknown error:` with nothing behind it before a commit, and five
lines of Biome's own source code after a write. Nothing said that Windows had refused a program, or
which one.

The hooks now say it first: "Windows did not start", the path of the program, what usually causes it,
where Windows lists its refusals and what to do in each case. What the tool printed still follows
before a commit. The Claude commit hook, the formatting after a write and this repository's own
pre-commit hook do so, and `ccgh doctor` warns when the configured formatter is refused.

Windows gives such a refusal no error of its own. Bun answers `EUNKNOWN` and Node `UNKNOWN`, which a
damaged file gets too, so the message names both causes and tells how to know which one it is. It
never suggests turning Smart App Control off.

That ambiguity is also what makes the tests real: a text file named `.exe` gets the same code. The
tests on Windows start one. It was compared on 2026-12-24 with nine launchers Smart App Control was
refusing, each refusal read in Windows' log: `EUNKNOWN` nine times. Biome's own program has not been
refused so far. The other systems check how the reports are read, and that they never announce a
refusal there.

When a `check` command goes through `bun run`, Bun does not name the program, so the message quotes the
command instead. Through npm nothing is added: Windows' own sentence is printed, in the language of the
system.
