---
title: Guard every language
date: 2026-12-28
participants:
  - tropi83
  - Claude
---

# Guard every language

## What prompted this

A project in Kotlin and Rust is about to start with ccgh, and two of the hook rules know JavaScript and
TypeScript only.

- `check-staged-files` runs `check` only when a staged file ends like a JavaScript, TypeScript, Astro, Vue or
  Svelte one. Tried on 2026-12-28 on `5040553`, with `"check": ["false"]`: a commit staging `a.ts` was
  refused, and commits staging `a.rs`, `A.kt`, `build.gradle.kts` or `Cargo.toml` were let through.
- `require-decision-notice` recognises a dependency in `package.json` only, and a test skipped or deleted
  in JavaScript or TypeScript only. This was read in the code, not tried.

The iteration that starts an empty project had left the first point open, as checked by CI alone.

## When `check` runs before a commit

**Chosen by the maintainer: on every commit, except one whose staged files are all text.** No list of
languages is kept, and a file nobody thought of is checked rather than let through. Three conditions came
with the choice:

- What counts as text is defined in one place, short and tested: Markdown files and ccgh's content directory,
  and nothing more without a reason.
- The test on `biome.json` is replaced, not removed: it now holds that a commit of `biome.json` alone is
  checked, and the specification says why.
- The notes of the next release say that `check` runs on more commits, in every repository.

What it costs, replayed on the commits people made in two repositories, merges and the bridge's left out:

| Rule | A Kotlin project, 14 commits | This repository, 261 commits |
| ---- | ---------------------------- | ---------------------------- |
| today's | 2 checked | 142 checked |
| every commit but text | 12 checked | 166 checked |
| a longer list of extensions | 12 checked | 142 checked |

- `check` runs more often in the repositories that already use ccgh, here mostly for version bumps and
  workflows.
- One test changes: it expects a commit of `README.md` and `biome.json` to be left alone, and `biome.json`
  decides what the linter does.
- Markdown stays left out everywhere, this repository's skills included, although its tests read them. That
  is so today, and CI checks them.

Found while trying it: the hook reads the staged files without those the commit deletes. A commit that only
deletes `A.kt` would have gone unchecked, though the code that called it no longer builds. The rule now asks
for the changes, deletions and both names of a moved file included. The other rules keep the list they had.

Rejected:

- **A longer list of extensions.** It changes nothing for the other repositories, and leaves the same hole for
  the next language.
- **A key in `ccgh.json`.** A project that sets it wrong is not guarded, and nothing says so.

## What asks for a decision

**Chosen by the maintainer: Kotlin and Rust, beside JavaScript and TypeScript, and no other language for now.**
It is a table of data in one module, one entry for each ecosystem, so that adding a language later is adding an
entry without touching the logic. Three precisions came with the choice:

- Kotlin's test directories are recognised by their shape, `src/<name>Test/`, and not by two fixed names:
  `src/test`, `src/androidTest`, `src/commonTest`, `src/jvmTest` and the others of Kotlin Multiplatform.
- Rust: `#[ignore]` and `#[ignore = "reason"]`, and a `Cargo.toml` wherever it is in the repository.
- Gradle: `build.gradle`, `build.gradle.kts`, `settings.gradle`, `settings.gradle.kts` and
  `gradle/libs.versions.toml`.

Each form was read on 2026-12-28 in the official documentation:

| Form | Where |
| ---- | ----- |
| `"group:name:version"`, `group`/`name`/`version`, `libs.<alias>`, in Kotlin and in Groovy | [Gradle 9.9.4, declaring dependencies](https://docs.gradle.org/current/userguide/dependencies_intermediate.html) |
| `[versions]`, `[libraries]` and `[plugins]` of `gradle/libs.versions.toml`, `libs.plugins.<alias>` | [Gradle 9.9.4, version catalogs](https://docs.gradle.org/current/userguide/version_catalogs.html) |
| `id("…") version "…"`, `id '…' version '…'`, `id("…").version("…")`, `kotlin("jvm")` | Gradle, [plugins](https://docs.gradle.org/current/userguide/plugins_intermediate.html) and best practices for [plugins](https://docs.gradle.org/current/userguide/best_practices_general.html) and [dependencies](https://docs.gradle.org/current/userguide/best_practices_dependencies.html) |
| `name = "1"`, inline tables, `[dependencies.name]`, the dev, build and target tables, `workspace = true` | [The Cargo Book, specifying dependencies](https://doc.rust-lang.org/cargo/reference/specifying-dependencies.html) |
| `#[ignore]`, `#[ignore = "reason"]` | [The Rust Reference, testing attributes](https://doc.rust-lang.org/reference/attributes/testing.html) |
| Integration tests in `tests/`, beside `src/` | [Rust By Example, integration testing](https://doc.rust-lang.org/rust-by-example/testing/integration_testing.html) |
| `@Ignore` of JUnit 4 | [JUnit 4.13.2](https://junit.org/junit4/javadoc/4.13.2/org/junit/Ignore.html) |
| `@Disabled` of JUnit 5 and 6 | JUnit [5.10.5](https://docs.junit.org/5.10.5/user-guide/) and [6.1.3](https://docs.junit.org/6.1.3/writing-tests/annotations.html) |
| `@Ignore` of kotlin.test | [kotlin.test](https://kotlinlang.org/api/core/kotlin-test/kotlin.test/-ignore/) |
| `src/test`, `src/androidTest`, and a variant's `src/androidTestMyFlavor` | Android, [test types and locations](https://developer.android.com/studio/test/test-in-android-studio) and [advanced setup](https://developer.android.com/studio/test/advanced-test-setup) |
| `src/commonTest`, `src/jvmTest`, `src/androidHostTest`, `src/androidDeviceTest` | Kotlin Multiplatform, [testing](https://kotlinlang.org/docs/multiplatform/multiplatform-run-tests.html) and the [Android plugin](https://developer.android.com/kotlin/multiplatform/plugin) |

Traps met on the way, each with its tests:

- Room, a common Android library, has an `@Ignore` of its own for the fields of an entity. The annotation counts
  in a test directory only.
- `include("domain:infra", "domain:api")` names the project's own modules, and `domain:api` reads like a library.
  Found in review: the first draft left out the first name only. All that `include` names is left out now, over
  several lines too, and a dependency that follows it is still seen.
- `src/latest` ends in `test`. The capital of `Test` counts, whatever the system.
- `version = "0.2.0"` in a `Cargo.toml` is the package's own, and `serde = "1"` a dependency. An edit does not
  show the table it falls in, so the keys a package gives itself are told apart by name.

Java test files count beside Kotlin ones, a precision made in review: an Android project often holds both, with the
same JUnit and the same Gradle.

Rejected:

- **Python, Go and Java with Maven too.** None of the projects under way could try them for real.
- **A key in `ccgh.json`.** Nobody needs one yet.
- **Asking on any edit of a build file.** Most edits of a `build.gradle.kts` declare no dependency, and a question
  asked for nothing is soon answered without reading.

## Not settled here

- A dependency that is only removed is not asked about, in any language, as today.
- `cfg_attr(…, ignore)` in Rust, and JUnit's conditions such as `@DisabledOnOs`, are not seen: they disable a test
  in some cases only.
