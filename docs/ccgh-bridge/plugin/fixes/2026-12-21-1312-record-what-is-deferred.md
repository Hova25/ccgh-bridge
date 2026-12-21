---
title: Record what is deferred
date: 2026-12-21
issue: null
pr: null
---

# Record what is deferred

Decision 002 fixes the order of the overhaul, and its table of the first part was a day behind:
it showed items 6 and 7 waiting for a release they got in 1.3.0, left out the guard on commits
made outside Claude released in 1.4.0, and listed items 8 and 9 as "to do". The work stops after
item 8, and the decision did not say what is left on purpose, so a team resuming later could not
tell a deferral from an oversight.

The table now gives the releases of items 6 and 7 and a row for the guard iteration, marks item
8 as taken up by the iteration `bridge/2026-12-21-1301-pin-actions-and-narrow-permissions`, and
item 9 as deferred. A paragraph under *Found on the way* says how item 8 settles the two
problems the bridge's token caused. A new section, *Deferred*, gives one entry each to item
9, the new-project mode, the roadmap in GitHub and the rework, saying where each starts. Only
the decision record changes.
