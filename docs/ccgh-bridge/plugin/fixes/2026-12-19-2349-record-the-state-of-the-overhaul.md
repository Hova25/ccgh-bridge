---
title: Record the state of the overhaul
date: 2026-12-19
issue: null
pr: null
---

# Record the state of the overhaul

Decision 002 fixes the order of the overhaul's first part, but did not say which items are done:
whoever picks up the work had to rebuild that from the pull requests and the releases. Two
problems found while shipping items 4 and 5 were recorded nowhere either: the runs started by
the bridge's own commits end as `failure` with no job, and the merge of a ship pull request
starts several `ccgh-sync` runs whose last ones fail when Actions may not open pull requests.

The decision now carries a section with the state of each item, its pull requests and the
release that carries it, and records the two problems, measured on 2026-12-19, under item 8,
with what items 6 and 7 must do about them.
