---
title: "Deferred: a mode for a new project"
order: 1
---

# Deferred: a mode for a new project

Started on 2026-12-26, in three steps, each merged before the next begins:

1. The hooks understand a repository with no commit: done by the fix
   `plugin/ask-before-the-first-commit`. The README says how it behaves.
2. `ccgh init` starts an empty project: done by the iteration
   `plugin/2026-12-26-2010-start-an-empty-project`. The README says how it behaves.
3. A skill, `/ccgh:start-project`, leads from the empty repository to the ordered list of
   iterations: not started.

This note holds what was worked out in December 2026 for the step left. It is not a specification:
its brainstorm still has to be held.

## The need

ccgh has to serve two situations without improvisation: grafting onto an existing project, and
starting one from nothing. Both work as far as the first iteration; choosing the iterations of a
whole product does not.

## What the mode has to do

1. **Hold the brainstorm of the product**, one question at a time: its aim, who it is for, its
   stack.
2. **Turn an idea into an ordered list of iterations.** From "a SaaS in React and NestJS" to a
   skeleton, then authentication, then billing, each opened afterwards with
   `/ccgh:open-iteration`. This is the link whose absence costs most.

## Where the repository stands

In a repository with no commit, `ccgh init` prepares the first commit, the user agrees to it, and
the steps on GitHub are given one by one. The checks are chosen by a task of the first iteration,
which `ccgh scaffold task … --checks` writes; the skill will have to run that command itself.

For the brainstorm, the README lists the superpowers plugin as recommended, and
`/ccgh:open-iteration` says what to do without it. Nothing covers the brainstorm of a whole product.

## Left open

- Whether a product brainstorm is a skill of ccgh's own or stays with superpowers.
- Where the ordered list lives: a file in the content tree, iterations in `draft`, or both. The
  overview wanted on GitHub depends on the answer; see `bridge/guide/the-plan-in-github.md`.
- How the list changes once the first iterations have shown it wrong.
