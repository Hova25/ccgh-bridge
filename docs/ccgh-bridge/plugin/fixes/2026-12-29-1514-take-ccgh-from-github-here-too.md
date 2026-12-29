---
title: Take ccgh from GitHub here too
date: 2026-12-29
issue: null
pr: null
---

# Take ccgh from GitHub here too

On a machine with a clone of this repository, one session opened in the clone made every other project
run the clone's hooks, unreleased code included, instead of the published ccgh. Claude Code knows one
source for each marketplace name, for the whole machine. This repository declared `ccgh-bridge` as its
own directory, every other project declares it as `Hova25/ccgh-bridge`, and a session here replaced the
second with the first. Nothing said so, except the path in the text of a refusal.

This repository now declares the GitHub source too, so there is nothing left to replace, and a test
holds the setting to it. It is guarded by the published ccgh, like any project. The code of a branch is
tried with `claude --plugin-dir .`, which lasts one session and touches no other project. The README
says both, and how to install ccgh in a new clone: without that, its sessions have no ccgh hook at all.

A second name for a local marketplace was considered. Claude Code takes the name from `marketplace.json`
and not from the settings, so it needs a second marketplace file, and a worktree would still run the
hooks of the main clone rather than those of its own branch.

The setting does not repair a machine where the clone already took over: the known source stays the
directory until `claude plugin marketplace add Hova25/ccgh-bridge --scope project` is run. A worktree
that still carries the old setting brings the problem back at its first session.

Measured on 2026-12-29 with Claude Code 2.1.318 on Windows, each time with a configuration of its own
and with `claude -p`. The folders have to be trusted: in one that is not, Claude Code ignores the
marketplaces a project declares, and the problem does not show.
