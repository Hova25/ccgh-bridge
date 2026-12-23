---
title: "Deferred: several agents under an orchestrator"
order: 3
---

# Deferred: several agents under an orchestrator

Not started. This is the second half of the rework decision 002 puts last. It is not a
specification: the brainstorm still has to be held. The plan belongs here because skills and hooks
would carry it; planning the waves would probably be a command of the engine.

## The need

Run the tasks of an iteration in parallel, without spending more on repairs than the parallel work
saves. Parallel work is not an aim in itself: it has to earn its cost.

The risk is not the merge conflict, which is visible. It is agents that reason apart: the back end
returns data in one shape and the front end expects another, or a calculation is done on both sides,
or on neither. That merges cleanly and breaks when it runs.

## What was worked out

1. **The contract first, alone.** A mandatory first task writes, in the code, what the others share:
   types, schemas, interfaces, folder layout. A human owns it. It is a module everyone imports,
   never an agreement in a conversation, and changing it restarts the agents it concerns. Consumers
   code against made-up data that conforms to it.
2. **Who does what, in the specification.** Types are not enough: a section says which side
   calculates, which side validates, and where each business rule lives.
3. **Waves planned from Files and Interfaces.** Files many tasks depend on are done first and
   alone; the rest is grouped by cohesion, and what depends on a group waits for it.
4. **Files given to each worker.** Each is told the files it owns and those it must not touch. A
   test that breaks goes back to the owner of the file.
5. **Contract tests after every merge** of a task into the iteration's branch.
6. **A blocking hook at the end of a task**, running `check` from `ccgh.json` and the contract
   tests, so that no worker can declare itself done while the contract is broken.
7. **An orchestrator that does not code.** It owns the contract with the human, plans the waves,
   gives each worker the specification, the contract, the task and its files, reviews each pull
   request against them, refuses any drift, and integrates. It stops at the human gates: validation,
   launch and the merge into the base branch.

The session in the iteration's worktree would become the orchestrator after
`/ccgh:launch-iteration`. Start with subagents, which are stable and cost less, and consider agent
teams once the division of the work has proved itself.

## Where the repository stands

- Every task already has the **Files** and **Interfaces** sections, which the validator demands, and
  its own branch, issue and pull request into the iteration's branch: the unit a worker could take.
- The specification is on the base branch before the work starts.
- `order` is the only sequence between tasks. Nothing plans waves, assigns files or runs at the end
  of a task, and tasks run one at a time.

## Left open

- Whether `order` is enough, or tasks need to name what they depend on.
- What enforces the ownership of files: a hook on writes, a check on the pull request, or both.
- How the end-of-task hook knows which contract tests to run, and what they cost each time.
- Which hook. Claude Code's documentation says that exit code 2 keeps a subagent from stopping on
  `SubagentStop`, and refuses the completion of a task on `TaskCompleted`. It does not say plainly
  whether `TaskCompleted` fires outside agent teams: try it before relying on it. Wherever it goes,
  the hook has to be declared in the plugin's `hooks/hooks.json`: Claude Code ignores the `hooks`
  written in the file of an agent that a plugin ships.
- Whether to measure one iteration done both ways, in time, tokens and conflicts repaired. Useful
  as a gauge, and optional.

## Sources

Read on 2026-12-19; the two pages of Claude Code's documentation were looked at again on 2026-12-23,
the hooks page only in part. They change: read them again before starting.

- [Contracts Parallelize Agents](https://understandingdata.com/posts/contracts-parallelize-agents/),
  for the contract.
- [When Parallelism Pays Off: Cohesion-Aware Task Partitioning](https://arxiv.org/html/2606.00953v1):
  up to 2.1 times as fast and up to 35% cheaper when work is divided by dependency, while naive
  parallel work costs more. Python projects only, with one small model.
- [When Are Parallel Subagents Effective for Coding?](https://arxiv.org/pdf/2611.33893): 1 to 5
  points better on hidden tests for up to 3.8 times the cost, and telling a single agent to check
  its own work recovers most of that. Few runs per configuration.
- [Agent teams](https://code.claude.com/docs/en/agent-teams): experimental and off by default; three
  to five teammates, each owning a different set of files.
- [Hooks](https://code.claude.com/docs/en/hooks), and
  [subagents](https://code.claude.com/docs/en/sub-agents) for what a plugin's agent ignores, read on
  2026-12-23.

The figures are trends from narrow studies, not laws.
