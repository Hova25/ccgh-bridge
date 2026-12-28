---
title: Guard every language
status: shipped
depends_on: []
impacts: []
validated_by: tropi83
validated_at: 2026-12-28T17:31:39.684Z
launched_by: tropi83
launched_at: 2026-12-28T17:45:36.158Z
launched_tasks:
  - tasks/01-check-every-commit-but-text.md
  - tasks/02-ask-in-kotlin-and-rust-too.md
---

# Guard every language

## Problem

Two hook rules know JavaScript and TypeScript only. In a project written in anything else, Claude commits
without the checks the project chose, and is not stopped before a decision that is the human's.

- `check-staged-files` runs `check` when a staged file has a JavaScript, TypeScript, Astro, Vue or Svelte
  extension. Tried on 2026-12-28 on `5040553`, with `"check": ["false"]`: a commit of `a.ts` was refused, and
  commits of `a.rs`, `A.kt`, `build.gradle.kts` and `Cargo.toml` went through.
- It does not see a file the commit deletes, in any language.
- `require-decision-notice` recognises a dependency in `package.json` only, and a test disabled or deleted in
  JavaScript or TypeScript only.

## Goals

1. `check` runs before every commit Claude makes, whatever its language, except one whose changes are all text.
2. What counts as text is defined in one place: Markdown files and ccgh's content directory.
3. A dependency added or changed, a test disabled and a test file deleted are asked about in Kotlin with Gradle
   and in Rust with Cargo, as they are in JavaScript and TypeScript.
4. What each ecosystem looks like is data, one entry each, in one module. Another language is another entry and
   its tests; the rule does not change.
5. An ordinary Kotlin or Rust file asks nothing.

## Non-goals

- **Any other language**, until a project can try it. Java is seen where a Gradle project mixes it with Kotlin, in
  its test directories and its build files, and nowhere else.
- **A key in `ccgh.json`**, for either rule.
- **Installing a JDK or Rust in the CI that `ccgh init` writes.** A project has its own workflow for that.
- **Seeing everything.** The hooks guard against Claude's mistakes, not against a Claude that means to get round
  them, and CI is the gate. The limits are listed under *Failure modes*.
- **`hooks/judge.ts` and `hooks/run.ts`.** Another piece of work changes them, see *Order of the work*.
- **A release.** It is made apart, as 1.8.0, with the notes below.

## Contract

### When `check` runs

`hooks/staged-text.ts` exports the one definition of text:

```ts
const isText: (given: { file: string; content: string }) => boolean;
```

It holds for a name that ends in `.md`, whatever its capitals, and for a file under `content`. Everything else
is not text: `biome.json`, `LICENSE`, `.txt`, `.mdx`, a name without an extension.

`Context` gains `stagedChanges: () => string[]`: the names `stagedFiles` gives, with the files the commit deletes
and both names of one it moves. `stagedFiles` does not change, and the other rules keep it.

`check-staged-files` lets a commit through without running `check` when it can tell what the commit records and
every change is text, a commit of nothing included. When it cannot tell, `check` runs, as today.

### What asks for a decision

`hooks/ecosystems.ts` exports the table:

```ts
type Written = { file: RegExp; text: RegExp };

export type Ecosystem = {
  name: string;
  dependencies: Written[];
  disabledTests: Written[];
  testFile: RegExp;
};

export const ecosystems: Ecosystem[];
```

`file` is matched against the path from the repository's root, `text` against what is written there, and
`testFile` against what a deleting command is given on its line.

| | JavaScript and TypeScript | Kotlin with Gradle | Rust with Cargo |
| --- | --- | --- | --- |
| A dependency | `package.json`, as today | `build.gradle`, `settings.gradle`, both with or without `.kts`: coordinates, `group` with `name`, `libs.<alias>`, a plugin with its version; any entry but a bundle of `gradle/libs.versions.toml` | any `Cargo.toml`: a version, `version`, `git`, `path` or `workspace`, `[dependencies.<name>]` in any table |
| A disabled test | as today | `@Disabled`, `@Ignore`, qualified or not, in a `.kt` or `.java` of a test directory | `#[ignore]`, `#[ignore = "…"]`, in any `.rs` |
| A test file | as today | `src/test`, `src/<name>Test`, and a variant's `src/testDebug` or `src/androidTestDebug` | a `.rs` under `tests/` |

The questions keep their words, and the harness is asked about as before.

## What changes for repositories already adopted

- `check` runs on more commits, in every repository: configuration, workflows, scripts, a file that is only
  deleted. Replayed on the 261 commits people made in this one, 166 would have been checked instead of 142.
- A repository that holds Gradle or Cargo files, or tests under `src/test`, sees new questions.
- No key, command or workflow changes, and nothing has to be run.

### For the notes of the next release

> **`check` now runs before every commit Claude makes, in every repository**, except one that changes only
> Markdown or ccgh's content. It ran only when a JavaScript or TypeScript file was staged. Expect it on commits
> of configuration, workflows or deleted files too; a slow `check` is felt more often.
>
> Claude now asks before it adds a dependency, disables a test or deletes a test file in Kotlin with Gradle and in
> Rust with Cargo, as it did in JavaScript and TypeScript.

## Tests

- **One test is replaced.** "ignores a commit staging nothing it can check" held that a commit of `README.md` and
  `biome.json` runs nothing. `biome.json` decides what the linter does, so a commit of it alone can break every
  check: a test now holds that it is checked. Another holds that a commit of text only is still left alone.
- The other tests of both rules keep their expectations. The helper of `check-staged-files` answers
  `stagedChanges` in place of `stagedFiles`.
- One line of test for each form of the table above, and others for what must ask nothing: ordinary Kotlin and
  Rust files, a project's own modules and version, every module `include` names, Room's `@Ignore`, `src/latest`.
- A real repository shows that a deleted file and a moved one are among the changes.
- The code of the tasks was run on 2026-12-28 on `4583f14`, on Linux: `bun run verify` passed, 1347 tests, none
  failing. Each pattern was then broken in turn, 39 changes in all, and the tests noticed every one.

## Failure modes

- **A slow `check`.** It runs on more commits. The hook's limit stays thirty minutes.
- **A worktree without the project's dependencies installed.** `check` fails there on a commit of `ccgh.json`
  alone, which went through before. The message gives what the command said.
- **Markdown that a project's tests read**, such as this repository's skills. It is not checked before a commit, as
  today; CI checks it.
- **A Rust unit test removed from its file**, or a test removed from any file that stays. No file is deleted, so
  nothing is asked, as today in JavaScript.
- **A whole `tests/` directory deleted by its name.** It is not asked about in Rust: many projects keep other things
  under that name.
- **A parent directory that holds tests**, as in `rm -rf app/src`. The command does not name them, and nothing is
  asked, as today in JavaScript.
- **`version = "1.4"` changed alone under `[dependencies.serde]`.** The edit does not show its table, and reads as
  the package's own version.
- **A catalog under another name than `libs`**, a dependency by a file, such as `files("a.jar")`, and one built
  from variables. They are not seen.

## Risks

- The patterns read text, not Gradle or TOML. A line that looks like a dependency is asked about for nothing; the
  tests hold the lookalikes met so far. An edit that shows only `"domain:api",`, out of a longer `include(…)`, is
  one that remains.
- The forms were read in documentation of 2026-12-28. The module says so beside each entry, and nothing warns when
  they age.

## Order of the work

Task 1 changes `hooks/context.ts` and `hooks/shell.ts`. A fix to the heart of the hooks is planned after 1.7.1:
this iteration is merged before it begins.

## Open questions

None blocking.
