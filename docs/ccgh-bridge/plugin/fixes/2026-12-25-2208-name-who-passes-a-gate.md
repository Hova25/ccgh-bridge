---
title: Name who passes a gate
date: 2026-12-25
issue: null
pr: null
---

# Name who passes a gate

A specification records who validated it and who launched it, and a brainstorm who took part. ccgh
read that name in the `USER` variable alone, which Windows does not set, so everything done from
Windows was recorded as `unknown`: 8 validations and 8 launches of 13. The two decisions ccgh keeps
for a human did not say which human took them.

The name is now the one git signs commits with in that repository, `git config user.name`. When git
has none, it is the name of the session, `USERNAME` then `USER`, and `unknown` only when nothing
answers. No network is used. An empty name, which git accepts, counts as none.

Someone recorded until now by the name of their session, on macOS or Linux, will be recorded by their
git name when the two differ. The `unknown` already written stay: they are history.

This says who, and proves nothing: anyone can set the name git gives. What proves a merge is the
GitHub account that made it.

`ccgh scaffold` also wrote the name into the brainstorm as it was, so that one such as `a: b`, `true`
or `1815` was read back as something else than text. It is now quoted when it has to be.
