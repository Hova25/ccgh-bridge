---
title: Read the git hooks key
order: 1
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Read the git hooks key

`ccgh.json` gains an optional boolean key, `gitHooks`, by which a repository declares that its own
git hooks run the checks of `check`. Only that declaration will let the commit hook leave a commit
to git (task 5), so a repository whose pre-commit hook scans for secrets or formats never loses
`check` by accident. This task makes the key a checked part of the file: `true` or `false`, a
`null` read as missing like every other key, anything else refused with a message naming it. Its
meaning is documented in the README by task 5, with the behaviour it turns on.

**Files**

- Modify: `src/configuration-file.ts`
- Test: `src/configuration.test.ts`

**Interfaces**

- Consumes: nothing.
- Produces: `Configuration["gitHooks"]: boolean | undefined`, read through the existing
  `configuration({ from })` of `src/configuration.ts`.

- [ ] **Write the failing test**

In `src/configuration.test.ts`, inside `describe("the configuration", …)`, before
`it("names the key whose value it cannot use", …)`:

```ts
  it("reads gitHooks, true or false, and a null as missing", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "gitHooks": true }', "utf8");
    expect(configuration({ from: root }).gitHooks).toBe(true);

    await writeFile(join(root, "ccgh.json"), '{ "gitHooks": null }', "utf8");
    expect(configuration({ from: root })).toStrictEqual({});

    await writeFile(join(root, "ccgh.json"), '{ "gitHooks": "yes" }', "utf8");
    expect(() => configuration({ from: root })).toThrow(
      "ccgh.json: gitHooks must be true or false",
    );
  });
```

`writeFile`, `join`, `root` and `configuration` are already defined in the file.

- [ ] **Run it to verify it fails**

```bash
bun test src/configuration.test.ts
```

Expected: FAIL on the `null` case. An unknown key is kept as written, so `null` comes back where
a missing key is expected, and `"yes"` would not be refused either.

- [ ] **Write the implementation**

In `src/configuration-file.ts`, in the object given to `z.looseObject`, after `format`:

```ts
    gitHooks: z.boolean({ error: "must be true or false" }).optional(),
```

`nullsDropped` reads its keys from `schema.shape`, so a `null` is dropped with no other change.

- [ ] **Run the tests to verify they pass**

```bash
bun test src/configuration.test.ts
bun run verify
```

Expected: PASS, 13 tests in `src/configuration.test.ts`.

- [ ] **Commit**

```bash
git add src/configuration-file.ts src/configuration.test.ts
git commit -m "Read gitHooks from ccgh.json"
```
