---
title: Decide what a path covers
order: 2
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Decide what a path covers

Write the function that says whether a file is in one of the paths of `language.except`. A path starts at the root of the repository
and a directory covers all it holds; only `*` and `**` are special; `\` reads as `/`; capitals are ignored on Windows alone. It is a
task of its own because every one of these rules can be judged without the hook: the function reads no disk, and the system is a
parameter, so that one machine tries the three.

**Files**

- Create: `hooks/exempt.ts`
- Test: `hooks/exempt.test.ts`

**Interfaces**

- Consumes: nothing from the first task
- Produces:
  `isExempt({ file, repository, except, platform? }: { file: string; repository: string; except: string[]; platform?: NodeJS.Platform }): boolean`
  in `hooks/exempt.ts`. `file` is absolute, or relative to `repository`; `platform` is the system that runs unless a test says
  otherwise

- [ ] **Write the failing test**

`hooks/exempt.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { isExempt } from "./exempt";

const repository = join(import.meta.dir, "..");

const covered = ({
  path,
  file,
  platform = "linux",
}: {
  path: string;
  file: string;
  platform?: NodeJS.Platform;
}) => isExempt({ file, repository, except: ["docs/other", path], platform });

describe("a path the refused words are allowed in", () => {
  it.each([
    ["tests/fixtures/fr", "tests/fixtures/fr"],
    ["tests/fixtures/fr", "tests/fixtures/fr/offer.txt"],
    ["tests/fixtures/fr", "tests/fixtures/fr/deep/.hidden/offer.txt"],
    ["tests/fixtures/fr/", "tests/fixtures/fr/offer.txt"],
    ["./tests/fixtures/fr", "tests/fixtures/fr/offer.txt"],
    ["app/src/main/res/values-fr", "app/src/main/res/values-fr/strings.xml"],
    ["packages/*/locales/fr", "packages/a/locales/fr/b.json"],
    ["**/fr.json", "fr.json"],
    ["**/fr.json", "packages/a/fr.json"],
    ["app/[lang]/fr.ts", "app/[lang]/fr.ts"],
    ["a/{fr,es}", "a/{fr,es}/b.ts"],
    ["!src", "!src/a.ts"],
    ["win\\fr", "win/fr/a.txt"],
    ["**", "src/a.ts"],
  ])("%s covers %s", (path, file) => {
    expect(covered({ path, file })).toBe(true);
  });

  it.each([
    ["tests/fixtures/fr", "tests/fixtures/french.txt"],
    ["tests/fixtures/fr", "packages/a/tests/fixtures/fr/offer.txt"],
    ["app/src/main/res/values-fr", "app/src/main/res/values-fr-rCA/strings.xml"],
    ["packages/*/locales/fr", "packages/a/b/locales/fr/b.json"],
    ["**/fr.json", "packages/a/en-fr.json"],
    ["app/[lang]/fr.ts", "app/l/fr.ts"],
    ["a/{fr,es}", "a/fr/b.ts"],
    ["a/f?", "a/fr/b.ts"],
    ["!src", "locales/a.ts"],
    ["", "src/a.ts"],
    [".", "src/a.ts"],
    ["/src", "src/a.ts"],
  ])("%s does not cover %s", (path, file) => {
    expect(covered({ path, file })).toBe(false);
  });

  it("covers nothing when the list is empty", () => {
    expect(isExempt({ file: "src/a.ts", repository, except: [] })).toBe(false);
  });

  it("is read from the root of the repository, for a file named in full", () => {
    const path = "tests/fixtures/fr";

    expect(covered({ path, file: join(repository, "tests", "fixtures", "fr", "a.txt") })).toBe(
      true,
    );
    expect(covered({ path, file: join(repository, "src", "a.ts") })).toBe(false);
  });

  it.each(["../other", "**"])("covers nothing out of the repository: %s", (path) => {
    expect(covered({ path, file: join(repository, "..", "other", "a.ts") })).toBe(false);
  });

  it.each<[NodeJS.Platform, boolean]>([
    ["win32", true],
    ["darwin", false],
    ["linux", false],
  ])("ignores capitals on Windows only: %s", (platform, expected) => {
    expect(covered({ path: "Tests/FR", file: "tests/fr/a.txt", platform })).toBe(expected);
  });

  it("reads an accented letter the same however it is stored", () => {
    for (const [one, other] of [
      ["NFC", "NFD"],
      ["NFD", "NFC"],
    ]) {
      const path = "textes/français".normalize(one);
      const file = "textes/français/a.md".normalize(other);

      expect(covered({ path, file }), one).toBe(true);
    }
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./hooks/exempt.test.ts
```

The file fails as a whole: `Cannot find module './exempt'`.

- [ ] **Write the implementation**

`hooks/exempt.ts`:

```ts
import { isAbsolute, relative } from "node:path";

type Given = {
  // As the hook names it, absolute, or relative to the repository.
  file: string;
  repository: string;
  // Paths from the root of the repository, as `language.except` lists them.
  except: string[];
  // The system whose capitals apply.
  platform?: NodeJS.Platform;
};

// Only * is special: [lang] is the name of a directory, and !src does not mean everything else.
const literal = (path: string): string => path.replace(/[[\]{}!?]/g, "\\$&");

const trimmed = (path: string): string => path.replace(/^(?:\.\/)+/, "").replace(/\/+$/, "");

const isOutside = (path: string): boolean => path.startsWith("../") || isAbsolute(path);

export const isExempt = ({
  file,
  repository,
  except,
  platform = process.platform,
}: Given): boolean => {
  // A list written on one system has to mean the same on the others.
  const shared = (path: string): string => {
    const written = path.replaceAll("\\", "/").normalize("NFC");

    return platform === "win32" ? written.toLowerCase() : written;
  };
  const inside = shared(isAbsolute(file) ? relative(repository, file) : file);

  if (isOutside(inside)) return false;

  return except.some((path) => {
    const pattern = literal(trimmed(shared(path)));

    return [pattern, `${pattern}/**`].some((glob) => new Bun.Glob(glob).match(inside));
  });
};
```

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add hooks
```

```bash
git commit -F - <<'EOF'
feat(plugin): decide which files a path of language.except covers

Bun's own patterns read !src as everything else and [lang] as one letter, and a
directory does not cover what it holds. A list also has to mean the same everywhere.

Record: 2027-01-02-1156-exempt-paths-from-refused-words/02-decide-what-a-path-covers
EOF
```
