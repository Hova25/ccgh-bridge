---
title: Adopt only the issues the bridge opened
date: 2026-12-29
issue: null
pr: null
---

# Adopt only the issues the bridge opened

The bridge recognised the issue of a task, or of a fix, by its `generated-from` mark alone, and anyone can open an issue
that carries one. In a public repository, a stranger could have a task follow their own issue: the bridge rewrote its
body and wrote its number in the task. They could also stop the issues of an iteration from being created, by naming a
task it does not have, or the issue of a fix, by naming its record.

An issue now counts as the bridge's only when the account it writes with opened it and its last line is the mark. It is
the rule `2026-12-29-0011-number-a-record-taken-over` already applies before closing an issue. It now holds when the
bridge plans the issues of an iteration, when it recovers a number a task never received, and when it looks whether a fix
already has its issue. Another issue is ignored, and the run names it:

```
left #42 alone: it names app/fixes/2026-12-29-1319-a.md, but the bridge did not open it
```

A task or a fix that already carries a number keeps its issue, whoever opened it: the number was written by the bridge,
or reviewed with the branch. A repository whose bridge used to write with another account therefore keeps what it has. An
issue opened by that other account and whose number was never written is no longer recovered: the bridge opens a new one,
and names the old one.

When only a stranger's issue names the record of a fix, the bridge used to write nothing and say so. It now opens the
issue of the fix.
