---
title: Check the reference of an iteration before using it as a path
date: 2026-12-27
issue: 348
pr: 347
---

# Check the reference of an iteration before using it as a path

`ccgh scaffold task <domain>/<iteration> <slug>` cut its reference on the slash and used both halves as
directories, without checking either. `ccgh scaffold task ../.. x` wrote `docs/tasks/01-x.md`, one level
above the content. A domain or an iteration that does not exist was created on the way, without a
specification, and `ccgh scaffold task app x` wrote into a directory named `undefined`. The command
answered 0 each time.

Both commands that take such a reference, `ccgh scaffold task` and `ccgh promote`, now check it in one
place, `src/model/iteration-reference.ts`, before reading or writing anything:

- its shape, `<domain>/<yyyy-mm-dd-HHMM>-<slug>`, the one `depends_on` already demands;
- then that the domain exists, and that the iteration holds a `spec.md`.

What is refused exits 1, writes nothing, and says which of these failed. A reference that worked on an
existing iteration gives the same files as before. The tests compare every file of the repository before
and after a refusal, sorted, since a recursive reading of a directory comes in no fixed order on Linux.

`ccgh promote` never left the content, since it looked the reference up among the iterations it had
loaded. It changes in what it says: the reference is judged first, so a mistyped one is named even when
something else in the content is invalid, and `ccgh promote --to ready`, without a reference, says what
was expected.

`ccgh scaffold iteration` and `ccgh scaffold fix` take `<domain>/<slug>`, which is not a reference, and
already refused a domain that is not a slug. They are left as they were: they accept a domain that does
not exist yet, and ignore what follows a second slash.
