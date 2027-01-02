---
title: Allow the refused words in those paths
order: 3
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Allow the refused words in those paths

`language.refuse` applies to every file of a repository, so the French translations of an application and the French examples its
tests need are refused. Let the Claude hook allow the words in the paths of `language.except`, and say in the refusal that the key
exists. A file reached by a link has several names, and the engine already asks the rule about each: one that is not covered is
enough to refuse. The message of a commit is judged whatever is listed.

**Files**

- Modify: `hooks/rules/enforce-language.ts`, `README.md`
- Test: `hooks/rules/enforce-language.test.ts`, `hooks/written-file.test.ts`

**Interfaces**

- Consumes:
  - `except?: string[]` in `language` of `Configuration`, which task 1 added
  - `isExempt({ file, repository, except }): boolean` from `hooks/exempt.ts`, which task 2 wrote
  - `repository()` in `Context`, asked only when `language.except` holds a path, so that no existing test has to describe it
- Produces: nothing another task relies on

- [ ] **Write the failing test**

Tests are added; no existing one changes. The one in `hooks/written-file.test.ts` starts the hook as Claude Code does, on a real
worktree, real links and a second repository.

```diff
diff --git a/hooks/rules/enforce-language.test.ts b/hooks/rules/enforce-language.test.ts
--- a/hooks/rules/enforce-language.test.ts
+++ b/hooks/rules/enforce-language.test.ts
@@ -164,6 +164,42 @@ describe("enforce-language", () => {
     expect(saidOf({ refuse, content })).toContain("Found: déjà, été.".normalize("NFC"));
   });
 
+  describe("with paths the words are allowed in", () => {
+    const context = fake({
+      configuration: () => ({
+        language: { refuse: ["pour", "avec"], except: ["tests/fixtures/fr"] },
+      }),
+      repository: () => "/repo",
+    });
+    const file = (path: string) => ({
+      tool_name: "Write",
+      tool_input: { file_path: path, content: "Une lettre pour vous, avec des mots." },
+    });
+
+    it("allows them there, and nowhere else", () => {
+      expect(decide({ context, input: file("tests/fixtures/fr/offer.txt") })).toBeNull();
+      expect(decide({ context, input: file("src/a.ts") })).toContain("Found: avec, pour.");
+    });
+
+    it("refuses them in the message of a commit, which names no file", () => {
+      expect(decide({ context, input: commit("pour tests/fixtures/fr, avec soin") })).toContain(
+        "Found: avec, pour.",
+      );
+    });
+  });
+
+  it("says how to allow a file, and never offers it for a commit", () => {
+    const context = fake({ configuration: () => french });
+    const words = "pour vous, avec des mots";
+
+    expect(decide({ context, input: write(words) })).toContain(
+      "add its path to language.except in ccgh.json",
+    );
+    expect(decide({ context, input: commit(words) })).toEndWith(
+      "Rewrite it, or change language.refuse in ccgh.json.",
+    );
+  });
+
   it.each([true, false])("asks whether a repository holds the file: %s", (held) => {
     const input = {
       tool_name: "Write",
diff --git a/hooks/written-file.test.ts b/hooks/written-file.test.ts
--- a/hooks/written-file.test.ts
+++ b/hooks/written-file.test.ts
@@ -251,6 +251,42 @@ describe("the refused words, by where the file is", () => {
     expect(await write(root, "data", "a", "letter.md")).toBe("refused");
   });
 
+  it("are allowed in the paths ccgh.json names, under every name of the file", async () => {
+    const except = ["tests/fixtures/fr", "app/src/main/res/values-fr", "../other"];
+    const allowing = JSON.stringify({
+      content: "notes",
+      language: { refuse: ["avec", "pour", "vous"], except },
+    });
+    const fixtures = join("tests", "fixtures", "fr");
+    const other = join(root, "other");
+
+    await writeFile(join(clone, "ccgh.json"), allowing, "utf8");
+    await writeFile(join(worktree, "ccgh.json"), allowing, "utf8");
+    await mkdir(join(clone, fixtures), { recursive: true });
+    await symlink(join(clone, "hooks"), join(clone, fixtures, "out"), "junction");
+    await symlink(join(clone, fixtures), join(clone, "alias"), "junction");
+    await mkdir(other);
+    git({ cwd: other, args: ["init", "-q"] });
+    await writeFile(join(other, "ccgh.json"), refusing, "utf8");
+
+    const expected: Array<[string, string]> = [
+      [join(clone, fixtures, "offer.txt"), "silent"],
+      [join(clone, "app", "src", "main", "res", "values-fr", "strings.xml"), "silent"],
+      [join(worktree, fixtures, "offer.txt"), "silent"],
+      [join(clone, "src", "a.ts"), "refused"],
+      [join(worktree, "src", "a.ts"), "refused"],
+      [join(clone, fixtures, "out", "a.ts"), "refused"],
+      [join(clone, "alias", "offer.txt"), "refused"],
+      [`${slashed(join(clone, fixtures))}/../../../src/a.ts`, "refused"],
+      [join(other, "a.md"), "refused"],
+    ];
+    const answers = await Promise.all(
+      expected.map(async ([file]) => [file, await answer({ file, content: french })]),
+    );
+
+    expect(answers).toEqual(expected);
+  });
+
   it("are those of the repository that holds the file, when it is another one", async () => {
     const other = join(root, "other");
 
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./hooks/rules/enforce-language.test.ts ./hooks/written-file.test.ts
```

Three tests fail: the words are refused in a listed path, by the rule and through the hook, and the refusal does not name the key.
The one on the message of a commit passes already, and holds what must not move.

- [ ] **Write the implementation**

```diff
diff --git a/hooks/rules/enforce-language.ts b/hooks/rules/enforce-language.ts
--- a/hooks/rules/enforce-language.ts
+++ b/hooks/rules/enforce-language.ts
@@ -1,6 +1,7 @@
 import { isAbsolute } from "node:path";
 import { wordsFound } from "../../src/refused-words";
 import type { Decide, HookInput } from "../context";
+import { isExempt } from "../exempt";
 
 const text = (input: HookInput): string => {
   const { content, new_string: newString, command } = input?.tool_input ?? {};
@@ -13,7 +14,7 @@ const text = (input: HookInput): string => {
 
 export const decide: Decide = ({ input, context }) => {
   // No default: which language a repository keeps out of its prose is its own decision.
-  const refused = context.configuration().language?.refuse ?? [];
+  const { refuse: refused = [], except = [] } = context.configuration().language ?? {};
 
   if (refused.length === 0) return null;
 
@@ -27,9 +28,18 @@ export const decide: Decide = ({ input, context }) => {
 
   if (isAbsolute(file) && context.isHeld?.(file) === false) return null;
 
+  const isAllowed =
+    file !== "" &&
+    except.length > 0 &&
+    isExempt({ file, repository: context.repository(), except });
+
+  if (isAllowed) return null;
+
   return [
     "This repository refuses the words below in its prose.",
     `Found: ${[...found].sort().join(", ")}.`,
-    "Rewrite it, or change language.refuse in ccgh.json.",
+    file === ""
+      ? "Rewrite it, or change language.refuse in ccgh.json."
+      : "Rewrite it. If this file is in that language on purpose, such as a translation, add its path to language.except in ccgh.json.",
   ].join("\n");
 };
```

The README documents the key beside `language.refuse`:

```diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -212,7 +212,15 @@ is the word list the prose hook refuses in comments, prose and commit messages.
 refused unless it is listed; `ccgh init` writes the empty list when the key is missing, so that
 the file shows the setting the repository runs with. Each entry is a regular expression that matches a
 whole word, accents included: a plain word is written as it is, and `c++` as `"c\\+\\+"`. One that is not
-valid is refused like any other value, and the message names it.
+valid is refused like any other value, and the message names it. `language.except` lists the paths where
+those words are allowed, such as translations or test data:
+`"except": ["app/src/main/res/values-fr", "**/fr.json", "tests/fixtures/fr"]`. A path starts at the
+repository's root, and a directory covers all it holds. `*` stands for any characters within one name and
+`**` for any directories; every other character is itself, and capitals are ignored on Windows only. Name
+each language: `**/values-*` covers Android's `values-night` too, which holds none. A file reached through a
+link is allowed only when its path and the one the link leads to are both listed. Commit messages are judged
+whatever is listed. Nothing but the review of the pull request stops a path that should not be there, and
+what a shell command writes, such as `cat > file`, is judged nowhere.
 
 `title` names the site, which is otherwise the repository's directory. `repository` is where
 its issues live, so that an issue number becomes a link; without it the number is printed
```

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add hooks README.md
```

```bash
git commit -F - <<'EOF'
feat(plugin): allow refused words in the paths a repository names

Translations and test data are in the refused language on purpose, and the only way
out was to give the words up for the whole repository.

Record: 2027-01-02-1156-exempt-paths-from-refused-words/03-allow-the-words-there
EOF
```
