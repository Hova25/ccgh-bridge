---
title: Ask in Kotlin and Rust too
order: 2
issue: 357
github:
  state: closed
  pr: 361
  merged_at: 2026-12-28T19:24:54Z
  synced_at: 2026-12-28T19:34:47.380Z
---

# Ask in Kotlin and Rust too

Ask before a dependency is added or changed, a test disabled or a test file deleted in Kotlin with Gradle and in
Rust with Cargo, as in JavaScript and TypeScript. What each ecosystem looks like moves to one table of data, one
entry each, so that another language is another entry and its tests. What is recognised in JavaScript and
TypeScript does not change, and an ordinary Kotlin or Rust file asks nothing. The Java tests of a Gradle project
count beside its Kotlin ones.

**Files**

- Create: `hooks/ecosystems.ts`
- Modify: `hooks/rules/require-decision-notice.ts`, `README.md`
- Test: `hooks/ecosystems.test.ts`

**Interfaces**

- Consumes: nothing from task 1. The two can be accepted or refused on their own.
- Produces: `Ecosystem` and `ecosystems: Ecosystem[]` in `hooks/ecosystems.ts`. The rule keeps
  `decide({ input, context })` and the words of its questions.

- [ ] **Write the failing test**

`hooks/ecosystems.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { ecosystems } from "./ecosystems";
import { fake } from "./fake-context";
import { decide } from "./rules/require-decision-notice";

const write = (file: string, text: string) =>
  decide({
    context: fake({}),
    input: { tool_name: "Edit", tool_input: { file_path: file, new_string: text } },
  });

const run = (command: string) =>
  decide({ context: fake({}), input: { tool_name: "Bash", tool_input: { command } } });

describe("a dependency", () => {
  it.each([
    ["build.gradle.kts", 'implementation("com.google.guava:guava:30.0-jre")'],
    ["app/build.gradle.kts", 'testImplementation("junit:junit:4.13.2")'],
    ["app/build.gradle.kts", 'implementation("org.springframework.boot:spring-boot-starter")'],
    ["app/build.gradle.kts", 'implementation(group = "com.google.guava", name = "guava")'],
    ["app/build.gradle.kts", "implementation(libs.guava)"],
    ["app/build.gradle.kts", "alias(libs.plugins.kotlin.jvm)"],
    ["build.gradle.kts", 'id("com.gradleup.shadow") version "8.3.4"'],
    ["build.gradle.kts", 'id("com.google.protobuf").version("0.9.4")'],
    ["build.gradle.kts", 'kotlin("jvm") version "2.4.21"'],
    ["app/build.gradle", "implementation 'com.google.guava:guava:32.1.2-jre'"],
    ["app/build.gradle", "implementation group: 'com.google.guava', name: 'guava'"],
    ["app/build.gradle", "implementation libs.guava"],
    ["app/build.gradle", "id 'com.gradleup.shadow' version '8.3.4'"],
    ["settings.gradle.kts", 'id("com.gradle.develocity") version "4.0"'],
    ["settings.gradle", "id 'com.gradle.develocity' version '4.0'"],
    [
      "build.gradle.kts",
      'include("domain:infra")\nimplementation("com.google.guava:guava:30.0-jre")',
    ],
    ["app/build.gradle", "include 'domain:infra'\nimplementation 'dom4j:dom4j'"],
    ["gradle/libs.versions.toml", 'groovy = "3.0.5"'],
    ["gradle/libs.versions.toml", 'my-lib = "com.mycompany:mylib:1.4"'],
    ["gradle/libs.versions.toml", 'guava = { module = "com.google.guava:guava", version = "1" }'],
    ["gradle/libs.versions.toml", 'my-lib.module = "com.mycompany:mylib"'],
    ["Cargo.toml", 'time = "0.1.12"'],
    ["Cargo.toml", 'time = "^1.2"'],
    ["Cargo.toml", 'version-compare = "0.2"'],
    ["crates/adblock/Cargo.toml", 'serde = { version = "1.0", features = ["derive"] }'],
    ["crates/adblock/Cargo.toml", 'regex = { git = "https://github.com/rust-lang/regex.git" }'],
    ["crates/adblock/Cargo.toml", 'hello_utils = { path = "hello_utils" }'],
    ["crates/adblock/Cargo.toml", "regex = { workspace = true }"],
    ["crates/adblock/Cargo.toml", "regex.workspace = true"],
    ["Cargo.toml", '[dependencies.awesome]\ndefault-features = false\nversion = "1.3.5"'],
    ["Cargo.toml", "[target.'cfg(windows)'.dev-dependencies.winhttp]"],
    ["Cargo.toml", "[workspace.dependencies.serde]"],
  ])("is asked about in %s: %s", (file, text) => {
    expect(write(file, text)).toMatch(/dependency/);
  });

  it.each([
    ["app/build.gradle.kts", 'implementation(project(":core"))'],
    ["app/build.gradle.kts", 'group = "fr.example"\nversion = "1.0.0"'],
    ["app/build.gradle.kts", 'versionName = "1.0.0"\nminSdk = 24'],
    ["app/build.gradle.kts", 'id("com.android.application")'],
    ["app/build.gradle.kts", 'freeCompilerArgs.add("-P:name:value")'],
    ["app/build.gradle.kts", "jvmTarget = libs.versions.jvm.get()"],
    ["build.gradle.kts", 'maven { url = uri("https://example.com/maven") }'],
    ["settings.gradle.kts", 'include(":app", ":core")'],
    ["settings.gradle.kts", 'include("domain:infra", "domain:api")'],
    ["settings.gradle.kts", 'include(\n  "domain:infra",\n  "domain:api",\n)'],
    ["settings.gradle", "include 'domain:infra', 'domain:api'"],
    ["settings.gradle", "include 'domain:infra',\n  'domain:api'"],
    ["gradle/libs.versions.toml", 'groovy = ["groovy-core", "groovy-json"]'],
    ["Cargo.toml", '[package]\nname = "adblock"\nversion = "0.2.0"\nedition = "2024"'],
    ["Cargo.toml", 'rust-version = "1.80"\nresolver = "3"'],
    ["Cargo.toml", "version.workspace = true\nlints.workspace = true"],
    ["Cargo.toml", "[dependencies]"],
    ["Cargo.toml", '[profile.release]\nopt-level = "z"\nlto = true'],
    ["docs/gradle.md", 'implementation("com.google.guava:guava:30.0-jre")'],
    ["src/main/kotlin/A.kt", 'val notation = "com.google.guava:guava:30.0-jre"'],
    ["src/lib.rs", 'let time = "0.1.12";'],
  ])("is not seen in %s: %s", (file, text) => {
    expect(write(file, text)).toBeNull();
  });
});

describe("a disabled test", () => {
  it.each([
    ["app/src/test/java/A.kt", "@Disabled\n@Test fun adds() {}"],
    ["app/src/test/java/A.kt", '@Disabled("until the box is back")'],
    ["app/src/androidTest/java/A.kt", "@Ignore @Test fun adds() {}"],
    ["shared/src/commonTest/kotlin/A.kt", '@Ignore("flaky")'],
    ["shared/src/jvmTest/kotlin/A.kt", "@org.junit.jupiter.api.Disabled"],
    ["app/src/testDebug/java/A.kt", "@Ignore"],
    ["app/src/test/java/A.java", "@Disabled\n@Test\nvoid adds() {}"],
    ["app/src/androidTest/java/A.java", '@Ignore("flaky")'],
    ["src/lib.rs", "#[test]\n#[ignore]\nfn slow() {}"],
    ["tests/blocking.rs", '#[ignore = "not yet implemented"]'],
  ])("is asked about in %s: %s", (file, text) => {
    expect(write(file, text)).toMatch(/disables a test/);
  });

  it.each([
    ["app/src/main/java/Entity.kt", "@Ignore val draft: String"],
    ["app/src/main/java/Entity.java", "@Ignore\npublic String draft;"],
    ["app/src/test/java/A.kt", "import org.junit.Ignore"],
    ["app/src/test/java/A.kt", "@DisabledOnOs(OS.WINDOWS)"],
    ["app/src/latest/A.kt", "@Ignore"],
    ["src/lib.rs", "#[must_use]\npub fn ignore(rule: &str) -> bool { true }"],
    ["README.md", "Mark a slow test with `#[ignore]` or `@Disabled`."],
  ])("is not seen in %s: %s", (file, text) => {
    expect(write(file, text)).toBeNull();
  });
});

describe("a deleted test", () => {
  it.each([
    "rm app/src/test/java/fr/example/CursorTest.kt",
    "git rm app/src/androidTest/java/Launch.kt",
    "rm -r shared/src/commonTest",
    "rm -r 'app/src/testDebug'",
    "Remove-Item app\\src\\test\\java\\A.kt",
    "RM crates/adblock/tests/blocking.rs",
    "rm tests/*.rs",
    "del native\\tests\\blocking.rs",
  ])("is asked about: %s", (command) => {
    expect(run(command)).toMatch(/deletes a test/);
  });

  it.each([
    "rm app/src/main/java/A.kt",
    "rm -r app/src/latest",
    "rm src/contest/A.kt",
    "rm src/test.ts",
    "rm src/lib.rs",
    "rm tests/fixtures/list.txt",
    "ls app/src/test",
    "./gradlew :app:testDebugUnitTest",
  ])("is not seen in: %s", (command) => {
    expect(run(command)).toBeNull();
  });
});

describe("ordinary code", () => {
  it.each([
    [
      "app/src/main/java/fr/example/Cursor.kt",
      'package fr.example\n\n/** Moves the pointer. */\nclass Cursor(private val name: String = "a:b") {\n  fun move() = Unit\n}\n',
    ],
    [
      "app/src/test/java/fr/example/CursorTest.kt",
      "import org.junit.Test\n\nclass CursorTest {\n  @Test fun moves() {}\n}\n",
    ],
    [
      "crates/adblock/src/lib.rs",
      '#[derive(Debug)]\npub struct Rule { pattern: String }\n\n#[cfg(test)]\nmod tests {\n  #[test]\n  fn matches() { assert_eq!("1", "1"); }\n}\n',
    ],
    ["crates/adblock/tests/blocking.rs", "#[test]\nfn blocks_an_ad() {}\n"],
  ])("asks nothing: %s", (file, text) => {
    expect(write(file, text)).toBeNull();
  });
});

// A pattern with the flag g or y remembers where it stopped, and would answer every other time.
it("holds no pattern that remembers its last answer", () => {
  const patterns = ecosystems.flatMap(({ dependencies, disabledTests, testFile }) => [
    testFile,
    ...[...dependencies, ...disabledTests].flatMap(({ file, text }) => [file, text]),
  ]);

  expect(patterns.filter(({ flags }) => /[gy]/.test(flags))).toEqual([]);
});
```

- [ ] **Run it to verify it fails**

```bash
bun test hooks/ecosystems.test.ts
```

Expected: FAIL, `hooks/ecosystems.ts` does not exist.

- [ ] **Write the implementation**

Each form was read in the official documentation; the brainstorm gives the pages and the date.

`hooks/ecosystems.ts`:

```ts
// What asks for a decision, one entry per ecosystem: the lines that declare a dependency, those that
// disable a test, and where its test files live. Adding a language is adding an entry and its tests;
// the rule that reads this table does not change.
//
// `file` is matched against a path from the repository's root, with forward slashes. `testFile` is
// matched against what a deleting command is given, where a path is written as its shell writes it.
type Written = { file: RegExp; text: RegExp };

export type Ecosystem = {
  name: string;
  dependencies: Written[];
  disabledTests: Written[];
  testFile: RegExp;
};

const javaScript: Ecosystem = {
  name: "JavaScript and TypeScript",
  dependencies: [{ file: /package\.json$/, text: /"[^"]+"\s*:\s*"[\^~]?\d/ }],
  disabledTests: [
    { file: /./, text: /\b(?:it|test|describe)\.(?:skip|todo)\b|\bxit\b|\bxdescribe\b/ },
  ],
  testFile: /\.(?:test|spec)\.[cm]?[jt]sx?\b/i,
};

const gradleScript = /(?:^|\/)(?:build|settings)\.gradle(?:\.kts)?$/;

// Read on 2026-12-28 in the documentation of Gradle 9.9.4 (declaring dependencies, version catalogs,
// plugins), JUnit 4.13.2, 5.10.5 and 6.1.3, kotlin.test, Android and Kotlin Multiplatform.
const kotlin: Ecosystem = {
  name: "Kotlin with Gradle",
  dependencies: [
    // "group:name:version", the version being optional. ":module" is one of the project's own, and so
    // is all that `include` names: up to its parenthesis, or to the end of a line that no comma
    // carries on.
    {
      file: gradleScript,
      text: /["'][A-Za-z][\w.-]*:[\w.-]+(?::[^"'\s]+)?["'](?<!\binclude(?:\s*\([^)]*|[ \t]+(?:[^(\n]|,[ \t]*\n)*))/,
    },
    // group = "…", name = "…". A project's own `group` stands alone.
    { file: gradleScript, text: /\bgroup\s*[:=]\s*["'][^"']+["']\s*,\s*name\s*[:=]/ },
    // An entry of the version catalog. `libs.versions` reads a number and declares nothing.
    { file: gradleScript, text: /\blibs\.(?!versions\b)\w/ },
    // id("…") version "…", id("…").version("…"), id '…' version '…', kotlin("jvm") version "…".
    {
      file: gradleScript,
      text: /\b(?:id|kotlin)[ \t]*\(?["'][^"']+["']\)?[ \t]*\.?[ \t]*version\b/,
    },
    // The catalog holds versions, libraries and plugins; a bundle only groups them.
    { file: /(?:^|\/)gradle\/libs\.versions\.toml$/, text: /^[ \t]*[\w.-]+\s*=\s*["{]/m },
  ],
  // Among the tests only: Room, for one, has an @Ignore of its own for the fields of an entity. Java
  // tests sit beside Kotlin ones, with the same JUnit.
  disabledTests: [
    {
      file: /(?:^|\/)src\/(?:test|\w+Test)(?:[A-Z]\w*)?\/.*\.(?:kt|java)$/,
      text: /@(?:[\w.]+\.)?(?:Disabled|Ignore)\b/,
    },
  ],
  // src/test, src/androidTest, src/commonTest, src/jvmTest…, and a variant's src/testDebug. Capitals
  // count: src/latest holds no test.
  testFile: /(?:^|[\\/\s"'])src[\\/](?:test|\w+Test)(?:[A-Z]\w*)?(?![\w.-])/,
};

const cargoManifest = /(?:^|\/)Cargo\.toml$/;

// The keys a package gives itself. An edit does not show the table it falls in, so `version = "0.2.0"`
// is told apart from `serde = "1"` by its name.
const packageKey =
  /(?:authors|categories|description|documentation|edition|exclude|homepage|include|keywords|license|license-file|lints|publish|readme|repository|resolver|rust-version|version)/;

// Read on 2026-12-28 in The Cargo Book (specifying dependencies, the manifest format) and The Rust
// Reference (testing attributes).
const rust: Ecosystem = {
  name: "Rust with Cargo",
  dependencies: [
    // [dependencies.serde], in any table of dependencies. The bare table declares nothing.
    {
      file: cargoManifest,
      text: /^[ \t]*\[(?:[^\]\n]*\.)?(?:dev-|build-)?dependencies\.[^\]\n]+\]/m,
    },
    // serde = "1", serde = { version = "1" }, serde = { git = "…" }, serde.workspace = true.
    {
      file: cargoManifest,
      text: new RegExp(
        `^[ \\t]*(?!${packageKey.source}\\s*[.=])[\\w-]+` +
          `(?:\\s*=\\s*"\\s*[\\^~=<>*\\d]` +
          `|\\s*=\\s*\\{[^}\\n]*\\b(?:version|git|path|workspace)\\s*=` +
          `|\\.(?:version|git|path|workspace)\\s*=)`,
        "m",
      ),
    },
  ],
  // A unit test lives beside the code it tests, so any Rust file may hold one.
  disabledTests: [{ file: /\.rs$/, text: /#\[\s*ignore\s*[\]=]/ }],
  testFile: /(?:^|[\\/\s"'])tests[\\/][^\s"']*\.rs\b/,
};

export const ecosystems: Ecosystem[] = [javaScript, kotlin, rust];
```

```diff
diff --git a/hooks/rules/require-decision-notice.ts b/hooks/rules/require-decision-notice.ts
--- a/hooks/rules/require-decision-notice.ts
+++ b/hooks/rules/require-decision-notice.ts
@@ -1,8 +1,10 @@
 import { isAbsolute, relative, sep } from "node:path";
 import type { Context, Decide } from "../context";
+import { ecosystems } from "../ecosystems";
 
-const skippedTest = /\b(?:it|test|describe)\.(?:skip|todo)\b|\bxit\b|\bxdescribe\b/;
-const deletedTest = /\b(?:rm|del|erase|ri|remove-item)\b[^\n]*\.(?:test|spec)\.[cm]?[jt]sx?\b/i;
+// A deleting command, and what its line gives it. The command is read whatever its capitals; the path
+// is for each ecosystem to recognise.
+const deletion = /\b(?:rm|del|erase|ri|remove-item)\b([^\n]*)/gi;
 // The harness is whatever decides how the assistant behaves: the session's own configuration
 // and, in a repository that carries the plugin, the plugin itself.
 const harness = [".claude/", ".claude-plugin/", "hooks/", "skills/"];
@@ -12,6 +14,24 @@ const harness = [".claude/", ".claude-plugin/", "hooks/", "skills/"];
 const fromRepository = ({ file, context }: { file: string; context: Context }) =>
   isAbsolute(file) ? relative(context.repository(), file).split(sep).join("/") : file;
 
+const writes = ({
+  what,
+  file,
+  text,
+}: {
+  what: "dependencies" | "disabledTests";
+  file: string;
+  text: string;
+}): boolean =>
+  ecosystems.some((ecosystem) =>
+    ecosystem[what].some((written) => written.file.test(file) && written.text.test(text)),
+  );
+
+const deletesATest = (command: string): boolean =>
+  [...command.matchAll(deletion)].some(([, rest = ""]) =>
+    ecosystems.some(({ testFile }) => testFile.test(rest)),
+  );
+
 export const decide: Decide = ({ input, context }) => {
   const {
     file_path: absolute = "",
@@ -22,11 +42,11 @@ export const decide: Decide = ({ input, context }) => {
   const file = fromRepository({ file: absolute, context });
   const text = content ?? newString ?? "";
 
-  if (deletedTest.test(command)) {
+  if (deletesATest(command)) {
     return "This deletes a test file. Confirm the decision before it happens.";
   }
 
-  if (file.endsWith("package.json") && /"[^"]+"\s*:\s*"[\^~]?\d/.test(text)) {
+  if (writes({ what: "dependencies", file, text })) {
     return "This adds or changes a dependency. Confirm the decision before it happens.";
   }
 
@@ -38,7 +58,7 @@ export const decide: Decide = ({ input, context }) => {
     return "This changes the harness itself. Confirm the decision before it happens.";
   }
 
-  if (skippedTest.test(text)) {
+  if (writes({ what: "disabledTests", file, text })) {
     return "This disables a test. Confirm the decision before it happens.";
   }
 
```

```diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -233,7 +234,10 @@ Three layers check a change, each reaching whom it can:
   workflow forbids, and before each of Claude's commits they run the commands of `check` in
   `ccgh.json`, whatever git hooks the clone has. They also refuse the obvious ways of skipping
   the git hooks, so that Claude does not skip them by mistake: `--no-verify`, `git commit -n`,
-  setting `HUSKY`, and `git -c core.hooksPath=`.
+  setting `HUSKY`, and `git -c core.hooksPath=`. They ask you before a dependency is added or
+  changed, a test disabled or a test file deleted, in JavaScript and TypeScript, in Kotlin with
+  Gradle and in Rust with Cargo; `hooks/ecosystems.ts` holds what they recognise, one entry for
+  each.
 - **The git hooks** run for anyone who commits from a clone of this repository, through Husky,
   which `bun install` sets up: before a commit, `bun hooks/git/check-staged.ts` runs Biome on the
   staged content itself, so a partially staged file is judged by what the commit records; before
```

- [ ] **Run the tests to verify they pass**

The tests of the rule are not touched, and hold that nothing changes for JavaScript and TypeScript:

```bash
bun test hooks/ecosystems.test.ts hooks/rules/require-decision-notice.test.ts
```

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add hooks README.md
```

```bash
git commit -m "Ask in Kotlin and Rust too"
```
