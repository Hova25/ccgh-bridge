---
title: End the validate workflow with a newline once it carries checks
date: 2026-12-19
issue: null
pr: null
---

# End the validate workflow with a newline once it carries checks

As soon as `check` in `ccgh.json` names a command, `ccgh init` appends the repository's install
and check steps to `.github/workflows/ccgh-validate.yml`, and the file then ended without a final
newline. Prettier refuses such a file whatever its settings, and so does any EditorConfig with
`insert_final_newline`, which this repository's own `.editorconfig` sets: a repository that
checks its formatting in CI failed on a file ccgh had written, right after the adoption task
asked it to list its checks. This repository's generated copy had the same defect.

The check steps now end with a newline, and a test asserts that every workflow `ccgh init` writes
ends with exactly one. The generated copy is regenerated with `bun bin/ccgh init --from ./`.

It was found by replaying the adoption of an existing repository whose CI runs
`prettier --check .`: init, the adoption iteration promoted to `ready` then `active`, a fix, an
iteration and a task scaffolded, and `init` run again with two checks. With this change, all
fifteen files ccgh wrote pass that repository's Prettier and Prettier's defaults. What remains
is the known case of a repository set to `singleQuote: true`, described in the record of the
double-quotes fix, and of a Biome-formatted repository with tab indentation, which reformats
`ccgh.json`; both are left to the repository's ignore files.
