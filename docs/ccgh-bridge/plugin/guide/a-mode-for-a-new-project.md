---
title: "Deferred: a mode for a new project"
order: 1
---

# Deferred: a mode for a new project

Started on 2026-12-26, in three steps, each merged before the next begins:

1. The hooks understand a repository with no commit: done by the fix
   `plugin/ask-before-the-first-commit`. The README says how it behaves.
2. `ccgh init` starts an empty project: not started.
3. A skill, `/ccgh:start-project`, leads from the empty repository to the ordered list of
   iterations: not started.

This note holds what was worked out in December 2026 for the two steps left. It is not a
specification: their brainstorms still have to be held.

## The need

ccgh has to serve two situations without improvisation: grafting onto an existing project, which
works, and starting one from nothing, which does not.

## What the mode has to do

1. **Accept an empty repository**, and create its first commit when there is none.
2. **Skip the adoption iteration, or shrink it to one step.** Choosing the checks of a repository
   that has no code yet is not worth a full cycle of validation, launch and shipping.
3. **Hold the brainstorm of the product**, one question at a time: its aim, who it is for, its
   stack.
4. **Turn an idea into an ordered list of iterations.** From "a SaaS in React and NestJS" to a
   skeleton, then authentication, then billing, each opened afterwards with
   `/ccgh:open-iteration`. This is the link whose absence costs most.

## Where the repository stands

Tried on 2026-12-26 in a repository with no commit:

- `ccgh init` refuses: "cannot tell the default branch". With the branch named in `ccgh.json`, it
  refuses again and asks for a first commit, because an adoption is a branch cut from one.
- Claude can make the first commit, once the user confirms it.

For the brainstorm, the README lists the superpowers plugin as recommended, and
`/ccgh:open-iteration` says what to do without it. Nothing covers the brainstorm of a whole product.

## Left open

- Whether ccgh writes the first commit itself or asks for it, and what goes into it.
- Whether a product brainstorm is a skill of ccgh's own or stays with superpowers.
- Where the ordered list lives: a file in the content tree, iterations in `draft`, or both. The
  overview wanted on GitHub depends on the answer; see `bridge/guide/the-plan-in-github.md`.
- How the list changes once the first iterations have shown it wrong.
