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
