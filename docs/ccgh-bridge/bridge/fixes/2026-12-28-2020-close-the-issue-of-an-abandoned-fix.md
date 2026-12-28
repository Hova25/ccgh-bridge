---
title: Close the issue of an abandoned fix
date: 2026-12-28
issue: null
pr: null
---

# Close the issue of an abandoned fix

The bridge opens an issue when the pull request of a fix opens, and only the merge closed it. When that pull
request was closed without being merged, its issue stayed open, and `ccgh bridge reconcile` failed every night
until somebody closed the issue by hand. It also failed, wrongly, while another pull request carried the same
record from a branch of another name.

`ccgh bridge sync` and `ccgh bridge reconcile` now close such an issue as not planned, with a comment naming the
pull request. They do it when the last pull request of the fix was closed without being merged, its record is not
on the base branch, and no open pull request closes the issue. When a pull request of the repository closes the
issue again, reopened or new, the bridge opens the issue again and says so. The run's log names every issue closed or
opened again, with the reason. `src/bridge/settle.ts` holds the rule.

What a reader would otherwise have to discover:

- The rule judges what GitHub says now, not the event. Three pull requests closed within two seconds left one
  `ccgh-sync` run cancelled in the queue, in a repository made for the trial on 2026-12-28; the next run, or the
  nightly one, closes what the cancelled one did not.
- The records are read from `origin/<base>`, not from the files at hand. When a pull request closes, `ccgh-sync`
  checks out what merging it would have given, which carries the record that never landed.
- The bridge opens an issue again only when it can read on GitHub that it closed it: the account of the last closing,
  and a comment by the same account, since the last reopening, ending with a mark of its own. The account alone is
  not enough: `actions/stale` closes under the same one, and the action accepts the token of a person.
- An issue a person closed is never touched. One a person opened again after the pull request was closed is not closed
  over them; `reconcile` keeps reporting it.
- An issue with no closed pull request to explain it, or whose last pull request was merged while the record is
  missing, stays open and `reconcile` still fails, saying why.
- A pull request from a fork never makes the bridge close or open an issue: anybody can open one, with any body.
- The first run after the update closes the older issues in this case too.

The three workflows concerned already had `issues: write` in every release that was checked, from `v1.0.0` on, so no
workflow changes.

Tried on 2026-12-28 and 2026-12-29 with the real workflows, in a public repository made for trials:

- Three pull requests closed together: GitHub cancelled the run of the second one, and all three issues were closed
  by the run of the first. GitHub gives `github-actions[bot]` as the account that closed them.
- A pull request whose run was cancelled by hand: the nightly run closed its issue.
- A pull request opened again, and another one carrying the same record: each issue was opened again, once. The first
  was then merged, and its issue ended as completed.
- An issue a person opened again stayed open, and the nightly run failed, naming them. One a person closed while a
  pull request was open stayed closed.
- Two nightly runs in a row wrote nothing more.

When another pull request takes a record over, the record keeps the number of the first one. That is another defect,
left as it is here.
