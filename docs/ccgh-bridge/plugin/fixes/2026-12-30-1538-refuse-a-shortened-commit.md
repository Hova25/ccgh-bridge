---
title: Refuse a shortened commit
date: 2026-12-30
issue: null
pr: null
---

# Refuse a shortened commit

`ccgh init --from Hova25/ccgh-bridge@e87519a` ended with success, and wrote that reference into `ccgh.json` and every
workflow. GitHub Actions refuses the start of a commit, "the shortened version of a commit SHA, which is not supported",
so none of these workflows could run. `ccgh doctor` did not see it either: it asks the API of GitHub whether the reference
exists, and the API accepts a shortened commit where Actions does not.

`ccgh init` now refuses a reference made of 7 to 39 hexadecimal characters before it writes anything, whether it comes from
`--from` or from `ccgh.json`. The message gives the whole command, with the full commit when GitHub knows it, and asks for
the 40 characters when it does not. `ccgh doctor` reports a `ccgh.json` that already holds one, as something to fix.

A tag or a branch can be named with the same characters, a date such as `20261230` for one. GitHub is therefore asked for
a tag or a branch of that name first, and the reference is accepted when there is one. When GitHub cannot answer, without
a network or without `gh`, `ccgh init` refuses such a name, since writing a commit Actions refuses is the worse mistake; the
full commit behind the tag is accepted. `ccgh doctor` answers `?` without `gh`, for the same reason.

Any other reference is accepted without a question to GitHub, as before. That Actions accepts a tag or a branch named like
a shortened commit was not tried.

The real command was run in empty repositories: a shortened commit, an unknown one and one without a network are refused
and leave nothing behind; `v1`, `main`, a full commit and a tag made of digits are accepted.
