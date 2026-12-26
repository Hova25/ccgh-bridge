---
title: Record item 9 as done
date: 2026-12-26
issue: null
pr: null
---

# Record item 9 as done

Decision 002 fixes the order of the overhaul, and it still showed item 9, the study on removing Bun, as
deferred and not started. The iteration `plugin/2026-12-25-1206-judge-each-call-in-one-process` has
since held that study, kept Bun, and brought the rules of the hooks into one process, released in
1.6.0. A team resuming the work would have started a study that is done.

- The row of item 9 says "done: Bun stays" and lists the iteration's pull requests (#294, tasks #297
  and #298, shipped by #299 and #300), the follow-up fix #303 and the release, 1.6.0 (#305). The
  paragraph above the table says items 1 to 9 are done.
- *Deferred* no longer lists item 9. A paragraph under the list says what was settled, and that a
  compiled program was not measured.
- The note `plugin/guide/a-light-plugin.md` said that item 9 "studies" whether Bun stays, and that
  `hooks/hooks.json` starts every rule. It now says what was decided, and that one process asks them
  all. The three other notes say nothing of item 9, or of Bun, and do not change.
