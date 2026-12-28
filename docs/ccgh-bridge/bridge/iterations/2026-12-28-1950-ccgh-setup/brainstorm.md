---
title: Let a project set up its checks in CI
date: 2026-12-28
participants:
  - tropi83
  - Claude
---

# Let a project set up its checks in CI

## What prompted this

`ccgh init` writes the commands of `check` into `ccgh-validate.yml`, and before them the steps that install what they
need. Those steps know bun, pnpm, Yarn and npm only. Read on 2026-12-28 on `7dbdbbf`, in `checkSteps` and `installSteps`
of `src/commands/init.ts`: a repository without a `package.json` gets no install step.

A project that checks itself with a Python, Rust or JVM tool has no good place to install it:

- An edit of `ccgh-validate.yml` is overwritten by the next `ccgh init`. Without its first line, the file is refused
  instead, and no longer follows ccgh.
- Another workflow does not help: its job installs on another machine than the one that runs `check`.

## A local action at a fixed path

**Chosen by the maintainer: the generated workflow calls `.github/actions/ccgh-setup` when the project has it.** The
project installs there whatever its checks need, and ccgh does not know what.

```yaml
      - name: Set up what the checks need
        if: hashFiles('.github/actions/ccgh-setup/action.yml', '.github/actions/ccgh-setup/action.yaml') != ''
        uses: ./.github/actions/ccgh-setup
```

- It comes after the package manager's install and right before the commands of `check`.
- It is written only when `check` has commands, as the install steps are.
- Both names of the file are looked for, `action.yml` and `action.yaml`. With one, a project that used the other would be
  ignored in silence. GitHub also accepts a directory that holds only a `Dockerfile`: that is not recognised, and is written
  down as a limit.
- `ccgh init` never creates the action. It only writes the step that calls it.
- This repository has a `check`, so its own workflow is generated again in the same iteration.

The trade-off: one more step in the workflow of every repository that has checks, skipped where the file is absent. A
repository already adopted gets it by running `ccgh init` again, which the release notes have to say.

Rejected:

- **Keeping such commands out of `check`,** in a workflow of the project's own that its ruleset requires too. `check`
  would no longer run them before Claude's commits, and two lists would have to agree.
- **Installing Python, a JDK or Rust from what the repository looks like.** Python alone means choosing between pip, uv,
  Poetry and PDM, and each language would bring its own.
- **A key in `ccgh.json`** holding commands or YAML. It is one more contract, and injected YAML is hard to check.

## `./`, and not `$/`

**Chosen by the maintainer: `uses: ./.github/actions/ccgh-setup`.** GitHub now recommends `$/path` for an action of the
same repository, and keeps `./path` for edge cases. This is one: the file may be absent.

Read in the code of the runner, and not tried: an action in `./` is looked for when its step runs, once `if` has been
evaluated. One in `$/` is resolved and downloaded while the job is prepared, before any `if`, so a repository without the
file would be expected to fail. The trial below has to prove the half this choice relies on.

## What it may do

**Chosen by the maintainer: it runs with the permissions of the `validate` job, `contents: read`, on the pull request's
code, as `check` does. No secret is ever given to it, and the specification says so.**

A pull request can change the action, but it can already change the scripts that `check` runs: nothing more is granted.
The README asks to pin by commit the third-party actions it calls, and says how to keep those pins current: see the
examples below.

## What `ccgh doctor` says

**Chosen by the maintainer: `ccgh doctor` reports a `check` that needs Python, Gradle or Cargo when the action is
missing, as a `note`, and the README shows one example for each language.** The image behind `ubuntu-latest`, Ubuntu
26.04 on 2026-12-28, already holds Python 3.14.4, Rust 1.100.1, Gradle 9.9.4 and three JDKs. `cargo test` can pass there
without any action.

It recognises the need by the files git tracks, wherever they are in the repository, as `git ls-files` lists them:
`pyproject.toml`, `requirements*.txt`, `Cargo.toml`, `build.gradle` and `settings.gradle`, both with or without `.kts`.
Python tooling in `tools/` or Rust in `native/` is seen; `node_modules` and what git ignores are not.

The note appears only when `check` has at least one command. It says that the tool may already be in the image, that its
version then changes with the image, and that `ccgh-setup` is where to fix it.

**One note for each language.** It names the file closest to the root, the first in alphabetical order when several are, and
counts the others, so that the same repository always reads the same line. When git cannot list the files, the verdict is
`?`, as it already is for `.claude/settings.json`.

**Rust is silent when git tracks `rust-toolchain.toml`, or `rust-toolchain`, at the root of the repository,** and only
there: that file already fixes the version. rustup looks for it from the current directory upwards, and `check` runs from
the root, in the hook as in CI. With the file in `native/` alone, `cargo test --manifest-path native/Cargo.toml` does not
see it, and the note is right. For Rust, the note names that file at the root as a remedy, beside `ccgh-setup`.

The exception is data, beside the files the note recognises: Rust, `Cargo.toml`, fixed by `rust-toolchain.toml` at the
root. An equivalent for another language is one more entry, not one more condition.

The trade-off: a repository that holds such a file for something its checks never use reads a note for nothing. A note fails
nothing.

Its tests: a file at the root and a file in a directory below give the note; a file git ignores, an empty `check` and the
action present give none. For Rust, `rust-toolchain.toml` at the root gives none; in `native/` alone, beside
`native/Cargo.toml`, or in a neighbouring directory, the note stays. Several files of one language give one note with the
right count, and two languages give two.

Rejected:

- **A `warn`.** `ccgh doctor --strict` would fail a repository that works.
- **Reading the commands of `check`.** A script such as `bun run verify` hides what it runs, as in this repository, and the
  list of tools to know would never end.
- **Looking at the root only.** Tooling kept in a directory of its own would not be seen.
- **One note for each file.** A repository of ten modules would bury the rest of the report.
- **One note for everything.** The remedies differ: `rust-toolchain.toml` is one for Rust only.
- **Silence for a `rust-toolchain.toml` beside the `Cargo.toml` or above it.** A command run at the root does not see one in
  a directory below, so the note would go exactly where it is needed.

## An action the workflow does not call

A project adopted before this change can take the new ccgh, add its action and forget to run `ccgh init` again. Its
workflow then never calls the action, nothing says so, and the note above is gone since the action is there. Today
`ccgh doctor` reads only the branch in that file.

**Chosen by the maintainer: a `fix` that says the action is there, that `ccgh-validate.yml` does not call it, and to run
`ccgh init`.** It appears only when `check` has at least one command. A workflow that triggers on another branch than
`base` already gets the same verdict and the same remedy. No repository starts failing by updating ccgh: it has to have
made the action first.

`ccgh doctor` looks for the exact step `ccgh init` writes, and a test holds that it recognises what `ccgh init`
generates, so that the two never part. The step is compared once read as YAML, not as text: `ccgh init` hands the file to
the project's formatter. Tried on 2026-12-28 with Prettier, `proseWrap: always` cuts the condition over two lines and
`tabWidth: 4` moves the step, while what is read stays the same.

An action git does not track does not exist for CI, so it counts as absent here and for the note.

Its tests: the action with an old workflow gives the `fix`; with a current workflow, no action, an empty `check`, or an
action git does not track, there is no `fix`.

Rejected:

- **A `warn`.** It is a failure, repaired by one command, and its neighbour is a `fix`.
- **The release notes alone.** Whoever forgets the command has no reason to read them again.

## Whose versions the checks run with

**Chosen by the maintainer: the README says that relying on a tool the image already holds is accepting that its version
changes with the image, and that `ccgh-setup` is where a project fixes its own.** The image is updated often, and GitHub
moves a `-latest` label to the next system gradually, over one to two months: meanwhile, two runs of the same commit may
not find the same versions.

## What the README shows

**Chosen by the maintainer: the tools the image already holds, and a third-party action for the JDK only.**

| Language | What the project commits | Tried |
| --- | --- | --- |
| Python | `pipx install uv==<version>` in `ccgh-setup` | by run 2 below |
| JVM | `actions/setup-java@<commit>  # vX.Y.Z` in `ccgh-setup`; the wrapper, `./gradlew`, fixes Gradle | no |
| Rust | `rust-toolchain.toml`, and no action | no |

An example no real run has proved is marked as not tried.

**No pin of ours in the README.** The action is written with `<commit>` and `vX.Y.Z`, and one line says how to find the
commit of a tag: `gh api repos/actions/setup-java/commits/<tag> --jq .sha`, tried on 2026-12-28.

**The pins that age are the project's own.** The README has it add the action's directory to its `dependabot.yml`, once
the action exists:

```yaml
  - package-ecosystem: github-actions
    directories:
      - /
      - /.github/actions/ccgh-setup
```

GitHub's documentation names only `/` for GitHub Actions: `.github/workflows`, and the `action.yml` or `action.yaml` of
the root. The code of Dependabot goes further. Read on 2026-12-28, not tried: in any other directory it reads the
`.yml` and `.yaml` files that are directly there, its own tests cover a composite action in a subdirectory, and it
reports an error for a directory that has none.

**`rust-toolchain.toml` is enough where rustup is there.** Its documentation says that the file chooses the toolchain, and
that the active toolchain is installed when it is absent, by default. Version 1.28.0 had stopped doing so and 1.28.1
restored it; the image holds 1.29.3. The file is looked for from the current directory upwards: a command run at the root
does not see the one in `native/`.

Rejected:

- **A pinned commit in the README, kept current by `bun run pins`.** It widens the iteration for an example.
- **One third-party action per language.** That is more code from others to watch, for versions the image's own tools fix.
- **`rustup toolchain install` in the action.** The committed file does it, on every machine and not in CI only.

## How it is tested

**Chosen by the maintainer: a test on the generated workflow, and real CI runs before the merge.**

The test holds that the step is there only when `check` has commands, that it says `./`, and that its condition names
`action.yml` and `action.yaml`.

The runs are made in a throwaway repository the maintainer creates:

| Run | The file | `check` | Expected |
| --- | --- | --- | --- |
| 1 | absent | `node --version` | the step is skipped, `validate` passes |
| 2 | installs `uv` with pipx | `uv --version` | the tool is there for `check`, `validate` passes |
| 3 | broken | `node --version` | `validate` fails, and its log names the action |
| 4 | absent | `uv --version` | `validate` fails |

Run 4 is the control of run 2: it shows that `uv` comes from the action. The image's list of software does not name `uv`,
whereas a trial with Python or Rust would pass without the action and prove nothing.

## Order of the work

**Chosen by the maintainer:** the code of `guard-every-language` first, merged on 2026-12-28 as `7502685`, then this iteration
in the `bridge` domain, then its release, and Python last, once a project needs it. This iteration changes neither
`hooks/judge.ts` nor `hooks/run.ts`, and makes no release.

## What was read

On 2026-12-28:

| What | Where |
| --- | --- |
| A local action needs a checkout first; `$/` is recommended | [Workflow syntax, `steps[*].uses`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepsuses) |
| `hashFiles` gives an empty string when nothing matches | [Expressions, `hashFiles`](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#hashfiles) |
| `hashFiles` may be used in `steps.if` | [Contexts, availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability) |
| When an action is looked for | `ActionManager.cs`, `ActionRunner.cs` and `StepsRunner.cs` of [actions/runner](https://github.com/actions/runner), default branch |
| `ubuntu-latest` is Ubuntu 26.04; how a `-latest` label moves | README of [actions/runner-images](https://github.com/actions/runner-images), *Latest Migration Process* |
| What `ubuntu-latest` holds | [Ubuntu 26.04 image](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2604-Readme.md), version 20261214.36.1 |
| Where Dependabot looks for actions | [Dependabot options, `directory`](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference) |
| How Dependabot reads a directory | `file_fetcher.rb` of `github_actions` and its spec, in [dependabot-core](https://github.com/dependabot/dependabot-core), default branch |
| `rust-toolchain.toml` chooses the toolchain | [The rustup book, overrides](https://rust-lang.github.io/rustup/overrides.html) |
| An absent toolchain is installed | [The rustup book, `RUSTUP_AUTO_INSTALL`](https://rust-lang.github.io/rustup/environment-variables.html), and the changelog of 1.28.0 and 1.28.1 |

## Not settled here

- **The environment on the machine of whoever works.** The action only serves CI. A new worktree has no `.venv` of its
  own, and `check` fails there until one is made, as it does today without `node_modules`.
- **Commands proposed by `--checks` for other languages,** and what the hooks ask about in Python: they belong to the
  iteration on Python.
- **Comparing every generated workflow with what the current version would write.** `ccgh doctor` could do it one day. It
  is another piece of work: each update of the pins would then make every repository differ, and what to say about that
  has to be decided first.
