---
title: Judge the checks of a bridge head
date: 2026-12-30
issue: null
pr: null
---

# Judge the checks of a bridge head

`ccgh checks <number>` answers 3, "pushed by the bridge, so the checks that matter did not run on it", for every pull
request whose last commit the bridge pushed. It said so from the author of the commit, without looking at the runs. GitHub
holds the runs of such a commit until someone approves them, then runs them like any other: a pull request whose checks
had all passed was refused.

`ccgh checks` now judges the runs of that commit. Once they have run, it answers as for any other commit: 0 when they
passed, 1 when one failed, and it waits while one runs. It still answers 3 in the cases where nothing can be judged, and
says which one it is:

- the checks wait for an approval: it names them, with their links, and says to run it again once they are approved. One
  that waits is enough, even when the others have run;
- they did not run: GitHub ended them without a job, or none was started for the pull request.

A failure comes first: when a check failed, the answer is 1, whatever waits beside it.

"The checks" are every workflow run and every check of the commit, as before. The command does not read which ones a
ruleset requires, so an optional workflow that waits for an approval is enough for a 3.

The README and `/ccgh:validate-iteration` said that the command would answer the same every time on such a commit. They
now send the reader to the approval first.

The tests hold what GitHub answered for the bridge's commit of #408, before its runs were approved and after. The command
was also run against GitHub on that commit, with the pull request presented as open since it is merged: ccgh 1.9.2
answered 3, the repaired one 0, and 3 with the first attempt of each run, the one that waited. One test expected the
defect, a 3 on a commit whose checks had passed; it now expects 0, and another keeps the 3 when nothing ran.
