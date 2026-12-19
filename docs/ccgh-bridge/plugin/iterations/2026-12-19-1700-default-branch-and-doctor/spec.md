---
title: Default branch and doctor
status: shipped
depends_on: []
impacts:
  - bridge
validated_by: unknown
validated_at: "2026-12-19T17:41:19.566Z"
launched_by: unknown
launched_at: "2026-12-19T17:47:43.690Z"
launched_tasks:
  - tasks/01-read-the-base.md
  - tasks/02-adoption-follows-the-base.md
  - tasks/03-bridge-and-hook-follow-the-base.md
  - tasks/04-skills-ask-for-the-base.md
  - tasks/05-doctor-reports-what-adoption-needs.md
---

# Default branch and doctor

## Problem

ccgh writes the name `main` wherever it needs the repository's default branch:

- `src/bridge/iteration-branch.ts` opens the bridge's own pull request with `--base main` and
  starts it from `main`;
- `src/commands/bridge.ts` links every issue to `blob/main/…` and lists a fix branch's records
  against `origin/main...HEAD`;
- `src/commands/init.ts` refuses to adopt from any other branch and cuts the adoption branch from
  `main`;
- `hooks/rules/protect-main-branch.ts` refuses commits only when `main` is checked out;
- the workflow templates `ccgh-push.yml`, `ccgh-sync.yml`, `ccgh-validate.yml` and
  `optional/ccgh-pages.yml` trigger on `main`;
- the skills `open-fix`, `open-iteration`, `validate-iteration` and `ship-iteration`, the
  `CLAUDE.md` template and the adoption templates tell the model to switch to, branch from and
  open pull requests against `main`.

A repository whose default branch is anything else cannot adopt ccgh: `init` refuses, and if
forced through, the workflows never trigger and the hook guards a branch nobody uses.

Adoption also leaves a repository depending on things nothing checks: `gh` installed and signed
in, the action's repository reachable by `uses:`, and the setting "Allow GitHub Actions to create
and approve pull requests", without which the bridge's pull request is refused. And every commit
the bridge pushes with `GITHUB_TOKEN` now leaves the runs it triggers in `action_required` until a
person approves them (GitHub's `GITHUB_TOKEN` documentation; observed on #137 to #147).

## Goals

- `ccgh.json` may carry `"base": "<branch>"`. Every part of ccgh that names the default branch
  reads it through one function, which answers `main` when the key is absent.
- Adopting a repository detects its default branch and writes `base`; a repository on `master`
  or `trunk` adopts ccgh with no hand editing.
- A repository that adopted ccgh before this, with no `base`, behaves exactly as today, and its
  generated files do not change when `ccgh init` runs again.
- `ccgh doctor` reports, read-only, what adoption depends on, and `ccgh init` prints that report
  when it finishes.

## Non-goals

- Fixing what the doctor finds. Changing Actions settings needs admin rights and the person's
  consent; the report says what to change and where.
- Writing with a GitHub App token by default, and narrowing workflow permissions: the bridge
  iteration that follows.
- Adopting an empty repository, or one with no remote: the mode for new projects.
- Following a renamed default branch automatically: the person changes `base` and runs `init`.
- The link in `src/bridge/relink.ts`, which names the repository ccgh came from.
- Prose that mentions `main` as an example without the model acting on it, such as the closing
  explanation of `launch-iteration`: it says `the default branch` instead, no command involved.

## Contract

**`ccgh.json`.** A new optional key, `base`, a branch name. The `Configuration` type gains
`base?: string`. Nothing else in the file changes shape.

**`baseBranch`.** In `src/configuration.ts`:

```ts
export const baseBranch = ({ from }: { from: string }): string =>
  configuration({ from }).base ?? "main";
```

Every reader listed in the problem calls it, or receives its value from a caller that did.

**`ccgh base`.** Prints `baseBranch` followed by a newline and exits 0. An invalid `ccgh.json`
exits 1 with the message `configuration` already throws. The skills call it as `$(ccgh base)`.

**`detectBase`.** In `src/default-branch.ts`:

```ts
export type Run = (input: { command: string; args: string[]; cwd: string }) => string;

export const detectBase = ({ repository, run }: { repository: string; run: Run }): string | null
```

It asks `git symbolic-ref --short refs/remotes/origin/HEAD` and strips the `origin/` prefix; when
that throws, `gh repo view --json defaultBranchRef --jq .defaultBranchRef.name`; when both throw
or answer nothing, `null`. `Run` throws on a non-zero exit.

**`ccgh init`, adopting** (no content directory yet). Before anything is written: the base is
`ccgh.json`'s `base` when present, otherwise `detectBase`; `null` refuses with
`refusing to adopt: cannot tell the default branch; add "base": "<branch>" to ccgh.json`. The
clone must be on that branch (`the clone is on X; run ccgh init from <base>`), and the adoption
branch is cut from it. `ccgh.json` in the adoption gains `base`.

**`ccgh init`, re-run** (content directory present). The base is `baseBranch`; nothing is
detected. `ccgh.json` is rewritten only when it has something to change, as today; `base` is
never added by a re-run.

**Templates.** Workflow templates write `__BASE__` where they write `main`; `init` replaces it as
it replaces `__ACTION__`. The `CLAUDE.md` template and the adoption templates do the same. With
`base` absent, every generated file is byte for byte what it is today.

**Bridge.** `filesArriving` diffs against `origin/<base>...HEAD`; `issueUrl` links to
`blob/<base>/…`; the iteration-branch writer starts from and targets `<base>`. The workflows
check out the repository, so the bridge reads `base` from the checked-out `ccgh.json`.

**Hook.** `protect-main-branch` keeps its name, compares the current branch with `baseBranch`, and
names that branch in its refusal.

**`ccgh doctor`.** Prints one line per check, in this order, then a final note:

```
ok    gh is installed and signed in
fix   base: ccgh.json says main, GitHub says trunk; set "base": "trunk" and run ccgh init
fix   workflows: ccgh-validate.yml triggers on main, base is trunk; run ccgh init
ok    action Hova25/ccgh-bridge@v1 is reachable
?     Actions may open pull requests: cannot tell without admin rights; see Settings > Actions > General > Workflow permissions
note  runs started by the bridge's own commits wait for approval while it writes with GITHUB_TOKEN; pass a GitHub App or personal token as the action's token input to avoid it
```

The checks:

1. `gh` installed (`gh --version`) and signed in (`gh auth status`).
2. `base` against `gh api repos/<repository> --jq .default_branch`.
3. The trigger branch of the generated `.github/workflows/ccgh-validate.yml` against `base`;
   no generated file is `?`.
4. The action, from `ccgh.json`'s `action`: `./` is ok; `owner/repo@ref` must answer
   `gh api repos/<owner>/<repo>/commits/<ref>`, and be public unless it is the repository itself.
5. `gh api repos/<repository>/actions/permissions/workflow`, `can_approve_pull_request_reviews`.

A check that needs `gh` answers `?` when check 1 failed. The repository is `ccgh.json`'s
`repository`, else what `gh repo view --json nameWithOwner` reports. Any answer the check did not
expect is `?`, never `ok`. Exit 1 when any line is `fix`, else 0; `?` and `note` never fail it.

**`ccgh init` and the doctor.** After a successful install or adoption, `init` prints the
doctor's report under a `Doctor:` line. Its exit code stays the one it has today. `run` takes an
optional `diagnose` so that tests replace the doctor, and `--no-doctor` skips it.

## Failure modes

- No `origin/HEAD` and no `gh` during an adoption: refused before anything is written, with the
  line to add by hand.
- `base` names a branch the clone is not on: the adoption refuses, naming both.
- `gh` missing, signed out or offline when the doctor runs: its checks answer `?` with the reason;
  `init` still succeeds.
- The workflow-permissions API answers 403 or 404 to a non-admin: `?`, naming the setting's page.
- `base` changed without running `init` again: the workflows still trigger on the old branch;
  check 3 reports it.

## Risks

- `$(ccgh base)` in a skill runs the installed `ccgh`. Skills and command ship in the same plugin
  version, so a skill never calls a `ccgh` that lacks the command.
- The hook reads `ccgh.json` on every commit it inspects. It already does for `check`; one more
  key costs nothing measurable.
- The doctor depends on GitHub's API shapes; a change there turns a check into `?`, not into a
  false `ok`.
- The approval note is printed to every repository, including ones that already pass a token,
  because the doctor cannot see secrets. It is a `note`, never a failure.
- Check 3 reads the trigger line of one generated file; a repository that hand-edits its
  generated workflows defeats it, as it defeats `init` already.

## Open questions

None blocking.
