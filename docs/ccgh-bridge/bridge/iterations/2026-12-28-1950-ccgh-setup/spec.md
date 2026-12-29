---
title: Let a project set up its checks in CI
status: shipped
depends_on: []
impacts: []
validated_by: tropi83
validated_at: 2026-12-28T23:20:31.853Z
launched_by: tropi83
launched_at: 2026-12-28T23:33:57.009Z
launched_tasks:
  - tasks/01-call-the-setup-action.md
  - tasks/02-say-when-checks-need-a-setup.md
---

# Let a project set up its checks in CI

## Problem

`ccgh init` writes the commands of `check` into `ccgh-validate.yml`, and before them the steps that install what
they need. Those steps know bun, pnpm, Yarn and npm only. Read on 2026-12-28 on `e027697`, in `installSteps` of
`src/commands/init.ts`: a repository without a `package.json` gets no install step.

A project whose checks need a Python tool, a JDK or a given version of Rust has no good place to set it up. An
edit of `ccgh-validate.yml` is overwritten by the next `ccgh init`, and another workflow installs on another
machine. `ccgh doctor` says nothing of it.

## Goals

1. A project sets up what its checks need in one file of its own, at a fixed path, and `validate` runs it right
   before the commands of `check`.
2. A project without that file, or without a command in `check`, sees no difference: its workflow gets no step.
3. `ccgh doctor` tells a project that may need it, and one whose action and workflow do not go together.
4. What `ccgh init` writes and what `ccgh doctor` looks for cannot part without a test failing.
5. The README shows how to fix a version in Python, for a JDK and in Rust, and how to keep the pins of the
   project's own action current.

## Non-goals

- **`hooks/judge.ts`, `hooks/run.ts` and `hooks/answer.ts`.** The team is about to change them. This iteration
  touches nothing under `hooks/`.
- **Installing a language for the project**, or guessing how it does. ccgh does not know what the action does.
- **Creating the action.** `ccgh init` only writes the step that calls it.
- **A key in `ccgh.json`.**
- **The machine of whoever works.** The action serves CI. A worktree still needs its own environment, such as a
  `.venv`, before `check` passes in it.
- **`bun run pins` and `pins-for-dependabot.yml`.** The README holds no pin of ours, so there is none to update.
- **Python in the hooks, or in what `--checks` proposes.** That is another iteration, once a project needs it.
- **A release.** It is made apart, with the notes below.

## Contract

### The step

Written in `ccgh-validate.yml` when `check` has at least one command **and git tracks
`.github/actions/ccgh-setup/action.yml` or `action.yaml`**, after the package manager's install and right before those
commands:

```yaml
      - name: Set up what the checks need
        uses: ./.github/actions/ccgh-setup
```

It has no `if`: where there is no action, there is no step. The ordinary path is to create the action, `git add` it, and
run `ccgh init` again. Removing the action takes `ccgh init` again too, which drops the step.

When the file is there and git does not track it, `ccgh init` writes no step and says so on the error output, with an
unchanged exit code:

```
ccgh-validate.yml does not call .github/actions/ccgh-setup/action.yml, which git does not track; run git add .github/actions/ccgh-setup/action.yml, then ccgh init again
```

When git does not answer, `ccgh init` cannot tell the two cases apart. It stops before it writes anything, the other
workflows, `ccgh.json` and `CLAUDE.md` included, gives the reason and exits 1:

```
refusing to write anything: cannot tell whether git tracks .github/actions/ccgh-setup: <what git said>
```

It asks git only when `check` has a command: otherwise there is no step to write.

It says `./`, though GitHub recommends `$/` for an action of the same repository: GitHub Enterprise Server does not have
`$/`, says GitHub's documentation, read on 2026-12-28. `./` asks for a checkout, which the job has already made.

`src/setup-action.ts` holds the step, once for both commands:

```ts
export const setupAction: string;
export const setupActionFiles: string[];
export const setupStep: string[];
export const trackedSetupAction: (given: { repository: string; run: Run }) => string | undefined;
export const callsSetupAction: (given: { workflow: string }) => boolean;
```

`callsSetupAction` compares the step once read as YAML, since the repository's formatter may have moved it. It reads it
with `js-yaml` 5, already a dependency of this repository: none is added.

This repository has no such action, so its own `ccgh-validate.yml` does not change.

### What the action may do

It runs with the permissions of the `validate` job, `contents: read`, on the code of the pull request, as `check`
does. **It is never given a secret**: the step passes it nothing, and the README says not to. A pull request can
change it, as it can already change the scripts `check` runs, and gains nothing by it.

### What `ccgh doctor` says

Only when `check` has at least one command, and only about files git tracks, since CI sees no others:

| The action | `ccgh-validate.yml` | The verdict |
| --- | --- | --- |
| present | has the step | nothing |
| present | does not have it | `fix`: `<file> is there and ccgh-validate.yml does not call it; run ccgh init` |
| present | not written | nothing more: the line about workflows already asks for `ccgh init` |
| absent | has the step | `fix`, below: `validate` fails |
| absent | does not have it, or not written | one `note` for each language found |

```
fix   ccgh-validate.yml calls .github/actions/ccgh-setup, which git does not track, so validate fails; git add the action, or run ccgh init to drop the step
```

`src/toolchains.ts` says what is looked for, as data:

```ts
export type Toolchain = { name: string; files: string[]; fixedBy: string[] };
export const toolchains: Toolchain[];
```

| Language | `files`, in any directory | `fixedBy`, at the root only |
| --- | --- | --- |
| Python | `pyproject.toml`, `requirements*.txt` | |
| a JDK | `build.gradle`, `settings.gradle`, both with or without `.kts` | |
| Rust | `Cargo.toml` | `rust-toolchain.toml`, `rust-toolchain` |

A language whose version is fixed is not noted. It has to be at the root: `check` runs there, and rustup looks for
the file from the current directory upwards, so one in `native/` alone may not be seen.

A note names the file closest to the root, the first in alphabetical order among equals, and counts the others:

```
note  native/Cargo.toml and 2 more: the checks may need Rust, which the image of ubuntu-latest may already hold, in a version that changes with the image; fix yours in .github/actions/ccgh-setup/action.yml, or with a rust-toolchain.toml at the root of the repository
```

When git does not answer, the verdict is `?`, as for `.claude/settings.json`.

### The README

A section, *Setting up what the checks need*: create the action, `git add` it, then run `ccgh init` again; the action with
`pipx install uv==<version>`, the step for a JDK, `rust-toolchain.toml` for Rust, how to find the commit of a tag, the directory to add to `dependabot.yml`, that
relying on the image is accepting that its versions change, and that the action never gets a secret. The examples
no real run has proved say so. The paragraph on `ccgh doctor` gains the note and the fix.

## What changes for repositories already adopted

- Nothing in their workflows, even when they run `ccgh init` again, until they make the action.
- `ccgh doctor` may show a `note`, which fails nothing, `--strict` included. Either `fix` can only reach a repository that
  has made the action.

### For the notes of the next release

> **Your project can now set up what its checks need in CI.** Create `.github/actions/ccgh-setup/action.yml`, `git add`
> it, then run `ccgh init` again: `validate` calls it right before the commands of `check`. Use it for a Python tool, a
> JDK, anything `ccgh init` does not install. Without that file, nothing changes and nothing has to be run.
>
> `ccgh doctor` has new lines, when `check` has a command. A `note` when the repository holds Python, Gradle or Cargo
> files and no such action: the image of GitHub may already hold the tool, in a version that changes with it. A `fix` when
> the action is there and `ccgh-validate.yml` does not call it, or the other way round: run `ccgh init` again.

## Tests

- **The generated workflow**, on a real git index: with `action.yml` and with `action.yaml` tracked, the step comes after
  the install and right before the commands, with `./` and no `if`; it is there without a `package.json`; it is absent
  without the action, when git does not track it, once it is removed, and when `check` is empty or missing. `ccgh init`
  says what to run when git does not track the action, a step it just dropped included, and never creates it. When git
  does not answer, it exits 1 with git's reason, and every file is as it was, the step included.
- **`ccgh doctor`**, on a real git index: the files at the root and below, ignored, not tracked, and with a
  neighbouring name; an empty `check`; several files and several languages; the file that fixes Rust at the root,
  beside `native/Cargo.toml` and in another directory; the action with an old workflow, with the one `ccgh init`
  writes, not tracked, and without a workflow; the step without the action, and after an action deleted without telling
  git before `ccgh init`; git that does not answer.
- No existing test changes what it expects. Those on the repository's checks now run in a real git repository, where they
  had an empty `.git`: `ccgh init` asks git a question there.
- The two tasks were taken from their files on 2026-12-29 and applied in order to a new clone of `e027697`, on
  Windows, each failing before its code and passing after it. The parts of `bun run verify` were then run side by
  side: 1417 tests passed, none failed, 9 were skipped.
- The code was broken in 34 ways, one at a time, and the tests noticed every one.

### Four real runs, before the merge

They prove what no test here can: that the action sets up a tool the next steps see. They are made once both tasks are
on the iteration's branch and before its pull request into `main` is merged, in a throwaway repository that the maintainer
creates, and deletes afterwards.

| Run | The action | `check` | Expected |
| --- | --- | --- | --- |
| 1 | absent | `node --version` | there is no step at all, `validate` passes |
| 2 | `pipx install uv==<version>` | `uv --version` | the log shows that version, `validate` passes |
| 3 | broken: YAML that cannot be read | `node --version` | `validate` fails, and its log names the action |
| 4 | absent | `uv --version` | there is no step at all, `validate` fails on `uv` |

Run 4 is the control of run 2: `uv` comes from the action and not from the image, whose list does not name it.

The repository starts with a `ccgh.json`, `{ "check": ["node --version"] }`, and a domain made by
`ccgh scaffold domain app`, committed. For each run: change `ccgh.json`, add or remove the action, `git add -A`, run the
`ccgh init` of the iteration's worktree, `bun <worktree>/bin/ccgh init --no-doctor`, add what it wrote, commit and push
to `main`, which starts `validate`. The first `git add` comes before `ccgh init`, which asks git whether the action is there. The commits
are the maintainer's: Claude's hook runs `check` first, and refuses where `uv` is not installed. Everything but the
runs themselves was tried on 2026-12-28 in a local repository.

The links to the four runs go in the pull request that ships the iteration. If one of them does not do what is
expected, nothing is merged and this specification is corrected.

## Failure modes

- **A project forgets `ccgh init` after making its action.** CI never calls it. `ccgh doctor` says `fix`.
- **It forgets `git add` before `ccgh init`.** No step is written, and `ccgh init` says what to run.
- **It removes the action and forgets `ccgh init`.** `validate` fails at the step, and `ccgh doctor` says `fix`.
- **It deletes the action from the disk, and runs `ccgh init` before telling git.** git still lists the file, so the step
  stays. `ccgh doctor` says `fix` once the deletion is staged, and not before.
- **git does not answer `ccgh init`**, because it is missing, broken, or refuses a directory that belongs to someone
  else. Nothing is written, the reason is given and the exit code is 1. `ccgh doctor` says `?`.
- **The action is broken.** `validate` fails at that step, before `check`. Run 3 shows what its author reads.
- **A `ccgh-validate.yml` without its first line.** `ccgh init` refuses to write over it and says so, and the `fix`
  stays until the project changes the step itself, exactly as above, or gives the file back.
- **An action made of a `Dockerfile` alone.** GitHub accepts one. Neither `ccgh init` nor `ccgh doctor` looks for it: it
  counts as absent. The README says so.
- **A `rust-toolchain.toml` that names no version**, or `stable`. Only its presence is looked at, and the note stays
  silent.
- **Python, Gradle or Cargo files the checks never use**, such as fixtures. The note is there for nothing.
- **A need no file shows**, such as a Go tool or a system package. `ccgh doctor` says nothing.

## Risks

- `./` is not what GitHub recommends for this, and may change one day. Only the repositories that have the action would
  notice.
- What `ccgh init` writes now depends on what git tracks, and not only on the files. Two people whose index differs may
  generate two workflows. The `fix` lines are there to tell.
- Changing one character of the step later turns every workflow that has it into a `fix`, for the projects that made
  the action. It is right, since they have to run `ccgh init`, and has to be in the notes of that release.
- That Dependabot reads the directory of the action was seen in its code and its tests on 2026-12-28. GitHub's
  documentation names only `/`. It was not tried.
- The examples for a JDK and for Rust come from documentation read on the same day, and were not tried.

## Order of the work

After `guard-every-language`, merged as `7502685`. Task 2 needs what task 1 produces. The release comes after the
iteration, and is not part of it.

## Open questions

None blocking. The versions of the four runs are chosen on the day.
