---
title: Report a formatter failure without its stack trace
date: 2026-12-19
issue: null
pr: null
---

# Report a formatter failure without its stack trace

When the host's formatter fails, ccgh reports the first five lines of what it printed: in the
warning `init`, `promote` and `scaffold` print, and in the reason the formatting hook gives the
model. A Prettier error that is not about the file itself, such as a plugin it cannot load, is
printed with its stack trace, so four of those five lines were `[error]     at …` frames pointing
into Prettier's own code, which tell neither the model nor the user anything. The independent
review of the neutral formatting iteration found it.

Stack frames are now left out before the five lines are taken, so the reason is the error's own
message. Everything else is kept as it was, in particular the lines with which Prettier shows
where a syntax error is, and Biome's diagnostics.
