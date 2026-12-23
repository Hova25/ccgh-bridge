---
title: "Deferred: a mode for a new project"
order: 1
---

# Deferred: a mode for a new project

Not started. Decision 002 puts it next, after the safety and compatibility work. This note holds
what was worked out in December 2026, so that a team can open the iteration without the
conversations it came from. It is not a specification: the brainstorm still has to be held.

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

Tried on 2026-12-23 in a repository with no commit:

- `ccgh init` refuses: "cannot tell the default branch". With the branch named in `ccgh.json`, it
  refuses again and asks for a first commit, because an adoption is a branch cut from one.
- `require-a-home` and `protect-main-branch` fail on `git rev-parse --abbrev-ref HEAD`, which has no
  answer there, and so refuse every commit Claude makes, the first one included.

For the brainstorm, the README lists the superpowers plugin as recommended, and
`/ccgh:open-iteration` says what to do without it. Nothing covers the brainstorm of a whole product.

## Left open

- Whether ccgh writes the first commit itself or asks for it, and what goes into it.
- Whether the hooks let a first commit through on the base branch, and how they tell it from any
  other.
- Whether a product brainstorm is a skill of ccgh's own or stays with superpowers.
- Where the ordered list lives: a file in the content tree, iterations in `draft`, or both. The
  overview wanted on GitHub depends on the answer; see `bridge/guide/the-plan-in-github.md`.
- How the list changes once the first iterations have shown it wrong.
