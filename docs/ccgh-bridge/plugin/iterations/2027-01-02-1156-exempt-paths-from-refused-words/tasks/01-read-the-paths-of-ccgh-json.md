---
title: Read language.except in ccgh.json
order: 1
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Read language.except in ccgh.json

A repository that refuses words needs a place to name the paths where they are allowed. Let `ccgh.json` hold them in
`language.except`, beside `language.refuse`, and refuse a value of the wrong type with a message that names it. Nothing uses the
paths yet: today the key is kept like any unknown one, whatever it holds.

**Files**

- Modify: `src/configuration-file.ts`
- Test: `src/configuration.test.ts`

**Interfaces**

- Consumes: `list(what)` in `src/configuration-file.ts`, which makes the two messages, and `words`, the type of `language.refuse`
  since the fix `2027-01-02-1230-read-accented-words`
- Produces: `language?: { refuse?: string[]; except?: string[] }` in `Configuration`

- [ ] **Write the failing test**

One test is added, and lines to two others, which lose none.

```diff
diff --git a/src/configuration.test.ts b/src/configuration.test.ts
--- a/src/configuration.test.ts
+++ b/src/configuration.test.ts
@@ -97,6 +97,9 @@ describe("the configuration", () => {
     await writeFile(join(root, "ccgh.json"), '{ "language": { "refuse": null } }', "utf8");
     expect(configuration({ from: root })).toStrictEqual({ language: {} });
 
+    await writeFile(join(root, "ccgh.json"), '{ "language": { "except": null } }', "utf8");
+    expect(configuration({ from: root })).toStrictEqual({ language: {} });
+
     await writeFile(join(root, "ccgh.json"), '{ "commits": { "convention": null } }', "utf8");
     expect(configuration({ from: root })).toStrictEqual({ commits: {} });
     expect(baseBranch({ from: root })).toBe("main");
@@ -109,6 +112,8 @@ describe("the configuration", () => {
       [{ check: "bun run lint" }, "ccgh.json: check must be a list of commands"],
       [{ check: ["bun run lint", 3] }, "ccgh.json: check[1] must be a string"],
       [{ language: { refuse: "foo" } }, "ccgh.json: language.refuse must be a list of words"],
+      [{ language: { except: "src" } }, "ccgh.json: language.except must be a list of paths"],
+      [{ language: { except: ["src", 3] } }, "ccgh.json: language.except[1] must be a string"],
       [{ language: [] }, 'ccgh.json: language must be an object such as { "refuse": [] }'],
       [{ commits: { ci: "on" } }, "ccgh.json: commits.ci must be true or false"],
       [
@@ -139,6 +144,14 @@ describe("the configuration", () => {
     },
   );
 
+  it("reads the paths the refused words are allowed in", async () => {
+    const language = { refuse: ["pas"], except: ["app/src/main/res/values-fr", "**/fr.json"] };
+
+    await writeFile(join(root, "ccgh.json"), JSON.stringify({ language }), "utf8");
+
+    expect(configuration({ from: root }).language).toEqual(language);
+  });
+
   it("keeps the words that are one", async () => {
     const refuse = ["été", "c'est", "e-mail", "etc.", "colou?r", "c\\+\\+"];
 
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./src/configuration.test.ts
```

Two tests fail: a `null` stays in the answer, and a value of the wrong type is accepted. The new test passes already, since an
unknown key is kept, and holds what must not move.

- [ ] **Write the implementation**

```diff
diff --git a/src/configuration-file.ts b/src/configuration-file.ts
--- a/src/configuration-file.ts
+++ b/src/configuration-file.ts
@@ -40,7 +40,7 @@ const schema = z.looseObject(
     format: flag,
     language: z
       .looseObject(
-        { refuse: words.optional() },
+        { refuse: words.optional(), except: list("paths").optional() },
         { error: 'must be an object such as { "refuse": [] }' },
       )
       .optional(),
@@ -71,7 +71,10 @@ const withoutNulls = ({ value, keys }: { value: unknown; keys: string[] }): unkn
     : value;
 
 // The keys inside the settings that are objects.
-const nested: Record<string, string[]> = { language: ["refuse"], commits: ["convention", "ci"] };
+const nested: Record<string, string[]> = {
+  language: ["refuse", "except"],
+  commits: ["convention", "ci"],
+};
 
 // Every reader took a null for a missing key before the file was checked, so a file written by
 // hand with one has to keep working. Unknown keys are left as they are.
```

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src
```

```bash
git commit -F - <<'EOF'
feat(plugin): read language.except in ccgh.json

A repository needs to name the paths where its refused words are allowed. A value of
the wrong type is refused like any other, rather than ignored.

Record: 2027-01-02-1156-exempt-paths-from-refused-words/01-read-the-paths-of-ccgh-json
EOF
```
