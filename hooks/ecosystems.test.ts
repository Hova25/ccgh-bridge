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
