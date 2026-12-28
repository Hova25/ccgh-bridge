---
title: Let a project set up its checks in CI
status: draft
depends_on: []
impacts: []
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
2. A project without that file, or without a command in `check`, sees no difference.
3. `ccgh doctor` tells a project that may need it, and a project that has it and whose workflow does not call it.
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

Written in `ccgh-validate.yml` when `check` has at least one command, after the package manager's install and
right before those commands:

```yaml
      - name: Set up what the checks need
        if: hashFiles('.github/actions/ccgh-setup/action.yml', '.github/actions/ccgh-setup/action.yaml') != ''
        uses: ./.github/actions/ccgh-setup
```

It says `./`, though GitHub recommends `$/` for an action of the same repository: the file may be absent. Read in
the code of the runner on 2026-12-28, `./` is looked for when the step runs, after its `if`, and `$/` while the job
is prepared, before any `if`. The runs below prove the first half.

`src/setup-action.ts` holds the step, once for both commands:

```ts
export const setupActionFiles: string[];
export const setupStep: string[];
export const callsSetupAction: (given: { workflow: string }) => boolean;
```

`callsSetupAction` compares the step once read as YAML, since the repository's formatter may have rewritten it.

This repository has a `check`, so its own `ccgh-validate.yml` is generated again.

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
| absent | any | one `note` for each language found |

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

A section, *Setting up what the checks need*: the action with `pipx install uv==<version>`, the step for a JDK,
`rust-toolchain.toml` for Rust, how to find the commit of a tag, the directory to add to `dependabot.yml`, that
relying on the image is accepting that its versions change, and that the action never gets a secret. The examples
no real run has proved say so. The paragraph on `ccgh doctor` gains the note and the fix.

## What changes for repositories already adopted

- Nothing until they run `ccgh init` again. The step then appears wherever `check` has a command, and is skipped
  where the action is absent.
- `ccgh doctor` may show a `note`, which fails nothing, `--strict` included. The `fix` can only reach a repository
  that has made the action.

### For the notes of the next release

> **Run `ccgh init` again to let your project set up what its checks need in CI.** `validate` then calls
> `.github/actions/ccgh-setup/action.yml`, when your repository has one, right before the commands of `check`: a
> Python tool, a JDK, anything `ccgh init` does not install. Without that file, nothing changes.
>
> `ccgh doctor` has two new lines, when `check` has a command. A `note` when the repository holds Python, Gradle or
> Cargo files and no such action: the image of GitHub may already hold the tool, in a version that changes with it.
> A `fix` when the action is there and `ccgh-validate.yml` does not call it: run `ccgh init` again.

## Tests

- **The generated workflow:** the step comes after the install and right before the commands, with `./` and both
  names in its condition; it is there without a `package.json`; it is absent when `check` is empty or missing; the
  action is never created.
- **`ccgh doctor`**, on a real git index: the files at the root and below, ignored, not tracked, and with a
  neighbouring name; an empty `check`; several files and several languages; the file that fixes Rust at the root,
  beside `native/Cargo.toml` and in another directory; the action with an old workflow, with the one `ccgh init`
  writes, not tracked, and without a workflow; git that does not answer.
- **One test is widened.** `tests/pins.test.ts` asks every `uses:` for a pinned commit, but for `./`. It now also
  lets through `./.github/actions/ccgh-setup`, by its exact name: an action of the same repository has no pin.
- The two tasks were taken from their files on 2026-12-28 and applied in order to a new clone of `e027697`, on
  Windows, each failing before its code and passing after it. The parts of `bun run verify` were then run side by
  side: 1411 tests passed, none failed, 9 were skipped.
- The code was broken in 24 ways, one at a time, and the tests noticed every one.

### Four real runs, before the merge

They prove what no test here can: how GitHub's runner treats the step. They are made once both tasks are on the
iteration's branch and before its pull request into `main` is merged, in a throwaway repository that the maintainer
creates, and deletes afterwards.

| Run | The action | `check` | Expected |
| --- | --- | --- | --- |
| 1 | absent | `node --version` | the step is skipped, `validate` passes |
| 2 | `pipx install uv==<version>` | `uv --version` | the log shows that version, `validate` passes |
| 3 | broken: YAML that cannot be read | `node --version` | `validate` fails, and its log names the action |
| 4 | absent | `uv --version` | the step is skipped, `validate` fails on `uv` |

Run 4 is the control of run 2: `uv` comes from the action and not from the image, whose list does not name it.

The repository starts with a `ccgh.json`, `{ "check": ["node --version"] }`, and a domain made by
`ccgh scaffold domain app`, committed. For each run: change the two files, run the `ccgh init` of the iteration's
worktree, `bun <worktree>/bin/ccgh init --no-doctor`, commit and push to `main`, which starts `validate`. The commits
are the maintainer's: Claude's hook runs `check` first, and refuses where `uv` is not installed. Everything but the
runs themselves was tried on 2026-12-28 in a local repository.

The links to the four runs go in the pull request that ships the iteration. If one of them does not do what is
expected, nothing is merged and this specification is corrected.

## Failure modes

- **A project forgets `ccgh init` after making its action.** `ccgh doctor` says `fix`.
- **The action is broken.** `validate` fails at that step, before `check`. Run 3 shows what its author reads.
- **A `ccgh-validate.yml` without its first line.** `ccgh init` refuses to write over it and says so, and the `fix`
  stays until the project adds the step itself, exactly as above, or gives the file back.
- **An action made of a `Dockerfile` alone.** GitHub accepts one, and the condition does not look for it: the step
  is skipped, and `ccgh doctor` counts the action as absent. The README says so.
- **A `rust-toolchain.toml` that names no version**, or `stable`. Only its presence is looked at, and the note stays
  silent.
- **Python, Gradle or Cargo files the checks never use**, such as fixtures. The note is there for nothing.
- **A need no file shows**, such as a Go tool or a system package. `ccgh doctor` says nothing.

## Risks

- `./` for an absent file rests on what the runner does today, read in its code. GitHub recommends `$/`, and may
  change the other one day. Run 1 would then fail in every repository, this one included, at its first pull request.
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
