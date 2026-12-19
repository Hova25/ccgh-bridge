---
title: Write YAML no quote setting disagrees with
order: 1
issue: 163
github:
  state: closed
  pr: 168
  merged_at: 2026-12-19T21:39:20Z
  synced_at: 2026-12-19T23:01:29.496Z
---

# Write YAML no quote setting disagrees with

Every front matter is read with js-yaml's `CORE_SCHEMA`, which has no date type, so a timestamp can
be written without quotes and still comes back as the string it was. `promote` and the bridge's
mirror stop re-dumping the whole front matter: they rewrite the lines of the keys they set and
keep every other byte, so what the host's formatter did to a title locally survives a commit the
bridge makes in CI. The workflow templates lose their two unnecessary quotes. This is a task of its
own because it holds in CI, where no formatter runs, and needs nothing from the tasks after it.

**Files**

- Modify: `src/model/front-matter.ts` — `parseFrontMatter` and `patchFrontMatter`; `stringifyFrontMatter` removed
- Create: `src/model/front-matter.test.ts`
- Create: `src/model/site-reads-timestamps.test.ts` — the documentation site reads unquoted timestamps
- Modify: `src/model/load.ts` — reads through `parseFrontMatter`
- Modify: `src/commands/promote.ts` — `applyPromotion` patches its keys
- Modify: `src/commands/promote.test.ts` — the quoting test asserts the new form
- Modify: `src/bridge/mirror.ts` — `edit` patches the keys that changed; the `date:` workaround goes
- Modify: `src/bridge/mirror.test.ts`
- Modify: `src/workflows/ccgh-push.yml`, `src/workflows/ccgh-reconcile.yml` — quotes removed
- Modify: `src/commands/init.test.ts` — the base test expects `fix/**` unquoted; a test of the templates
- Modify: `.github/workflows/ccgh-push.yml`, `.github/workflows/ccgh-reconcile.yml` — regenerated

Three existing tests change, none is deleted, and each asserted the behaviour this task replaces:
`src/commands/promote.test.ts` "quotes what it writes the way Prettier does by default" is rewritten;
the `'[trunk, "fix/**"]'` expectation in `src/commands/init.test.ts` loses its quotes; and the
`frontMatter` helper of `src/bridge/mirror.test.ts` reads through `parseFrontMatter`, because with
gray-matter's own js-yaml 3 an unquoted `synced_at` comes back as a `Date` and "writes the state and
stamps synced_at" would fail. Say so in the pull request: the repository's rules ask for notice
before a test changes.

**Interfaces**

- Consumes: nothing.
- Produces, in `src/model/front-matter.ts`:
  - `parseFrontMatter(text: string): { data: Record<string, unknown>; content: string }`
  - `patchFrontMatter({ text, set }: { text: string; set: Record<string, unknown> }): string`,
    which throws `no front matter to patch`, or
    `the front matter has a shape this writer cannot patch line by line`, and writes nothing.

- [ ] **Write the failing test**

Create `src/model/front-matter.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { parseFrontMatter, patchFrontMatter } from "./front-matter";

const at = "2026-12-19T17:41:19.566Z";
const document = (lines: string[], body = "Body, kept byte for byte.\n"): string =>
  ["---", ...lines, "---", body].join("\n");

describe("parseFrontMatter", () => {
  it("reads an unquoted timestamp as the string it was written as", () => {
    expect(parseFrontMatter(document([`when: ${at}`])).data.when).toBe(at);
  });

  it("reads a quoted timestamp as the same string, so files written before stay valid", () => {
    expect(parseFrontMatter(document([`when: "${at}"`])).data.when).toBe(at);
    expect(parseFrontMatter(document([`when: '${at}'`])).data.when).toBe(at);
  });

  it("reads a day as a string too, never as a Date", () => {
    expect(parseFrontMatter(document(["date: 2026-09-21"])).data.date).toBe("2026-09-21");
  });

  it("returns the body without the front matter", () => {
    expect(parseFrontMatter(document(["title: T"])).content).toBe("Body, kept byte for byte.\n");
  });
});

describe("patchFrontMatter", () => {
  it("rewrites only the keys it is given and leaves every other line as it was", () => {
    const text = document([
      "title: 'Quoted: the way the host formatter left it'",
      "summary: A line much longer than eighty characters, which js-yaml would fold if it dumped it again",
      "status: draft",
    ]);

    expect(patchFrontMatter({ text, set: { status: "ready" } })).toBe(
      text.replace("status: draft", "status: ready"),
    );
  });

  it("writes a timestamp without quotes", () => {
    const text = document(["status: draft"]);

    expect(patchFrontMatter({ text, set: { when: at } })).toBe(
      document(["status: draft", `when: ${at}`]),
    );
  });

  it("appends an absent key before the closing fence, in the order given", () => {
    const text = document(["title: T"]);

    expect(patchFrontMatter({ text, set: { a: 1, b: null } })).toBe(
      document(["title: T", "a: 1", "b: null"]),
    );
  });

  it("replaces a nested mapping and a sequence as a whole", () => {
    const text = document([
      "title: T",
      "github:",
      "  state: null",
      "  pr: null",
      "list:",
      "- a",
      "- b",
      "",
      "after: kept",
    ]);
    const patched = patchFrontMatter({
      text,
      set: { github: { state: "closed", pr: 7 }, list: ["c"] },
    });

    expect(patched).toBe(
      document([
        "title: T",
        "github:",
        "  state: closed",
        "  pr: 7",
        "list:",
        "  - c",
        "",
        "after: kept",
      ]),
    );
  });

  it("removes a key set to undefined", () => {
    const text = document(["title: T", "gone: yes"]);

    expect(patchFrontMatter({ text, set: { gone: undefined } })).toBe(document(["title: T"]));
  });

  it("quotes with double quotes only a value that needs quotes", () => {
    const text = document(["title: T"]);

    expect(patchFrontMatter({ text, set: { by: "a: b" } })).toBe(
      document(["title: T", 'by: "a: b"']),
    );
  });

  it("never folds a long value", () => {
    const long = "word ".repeat(30).trim();
    const patched = patchFrontMatter({ text: document(["title: T"]), set: { long } });

    expect(patched).toContain(`long: ${long}\n`);
  });

  it("keeps Windows line endings", () => {
    const text = "---\r\ntitle: T\r\nstatus: draft\r\n---\r\nBody\r\n";

    expect(patchFrontMatter({ text, set: { status: "ready" } })).toBe(
      "---\r\ntitle: T\r\nstatus: ready\r\n---\r\nBody\r\n",
    );
  });

  it("refuses a front matter it cannot patch line by line rather than corrupt it", () => {
    const text = document(["first: &shared 1", "second: *shared"]);

    expect(() => patchFrontMatter({ text, set: { first: 2 } })).toThrow(
      "the front matter has a shape this writer cannot patch line by line",
    );
  });

  it("refuses a file with no front matter", () => {
    expect(() => patchFrontMatter({ text: "Just a body.\n", set: { a: 1 } })).toThrow(
      /no front matter/,
    );
  });
});
```

Create `src/model/site-reads-timestamps.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
// The function Astro's content loader calls on every entry (astro/dist/content/utils.js), so
// this reads front matter exactly as the documentation site does, without building it.
import { parseFrontmatter } from "@astrojs/internal-helpers/frontmatter";
import { iterationSchema, taskSchema } from "./schemas";

const at = "2026-12-19T17:41:19.566Z";

const specification = (when: string): string =>
  [
    "---",
    "title: T",
    "status: ready",
    "validated_by: someone",
    `validated_at: ${when}`,
    "---",
    "",
  ].join("\n");

const task = (when: string): string =>
  [
    "---",
    "title: T",
    "order: 1",
    "github:",
    "  state: closed",
    `  merged_at: ${when}`,
    "---",
    "",
  ].join("\n");

describe("the documentation site", () => {
  it("reads an unquoted validation timestamp as the quoted one", () => {
    const read = (text: string) => iterationSchema.parse(parseFrontmatter(text).frontmatter);

    expect(read(specification(at)).validated_at).toEqual(
      read(specification(`"${at}"`)).validated_at,
    );
    expect(read(specification(at)).validated_at).toEqual(new Date(at));
  });

  it("reads an unquoted merge timestamp as the quoted one", () => {
    const read = (text: string) => taskSchema.parse(parseFrontmatter(text).frontmatter);

    expect(read(task(at)).github.merged_at).toEqual(new Date(at));
    expect(read(task(`'${at}'`)).github.merged_at).toEqual(new Date(at));
  });
});
```

In `src/bridge/mirror.test.ts`, keep `import matter from "gray-matter";` (one test reads a `date:`
the way gray-matter does), add `import { parseFrontMatter } from "../model/front-matter";`, and make
the `frontMatter` helper read through it:

```ts
const frontMatter = async ({
  root,
  path,
}: {
  root: string;
  path: string;
}): Promise<Record<string, unknown>> =>
  parseFrontMatter(await readFile(join(root, path), "utf8")).data;
```

Then append, adding `writeCompletion` to the import from `./mirror`:

```ts
describe("what the mirror leaves alone", () => {
  it("rewrites only the keys it owns, keeping every other line as the host's formatter left it", async () => {
    const root = await tree();
    const original = await readFile(join(root, taskFile), "utf8");
    const styled = original.replace(
      "title: Declare the schemas",
      "title: 'Declare: the schemas, in a title long enough that js-yaml would fold it at eighty'",
    );

    await writeFile(join(root, taskFile), styled, "utf8");
    await writeIssueNumbers({ root, created: [{ file: taskFile, number: 42 }] });

    expect(await readFile(join(root, taskFile), "utf8")).toBe(
      styled.replace("issue: null", "issue: 42"),
    );
  });

  it("writes the time of a merge without quotes", async () => {
    const root = await tree();

    await writeCompletion({
      root,
      completion: { file: taskFile, pr: 7, mergedAt: "2026-12-19T17:57:07Z" },
    });

    expect(await readFile(join(root, taskFile), "utf8")).toMatch(
      /^ {2}merged_at: 2026-12-19T17:57:07Z$/m,
    );
  });
});
```

In `src/commands/promote.test.ts`, replace the test "quotes what it writes the way Prettier does by
default" with:

```ts
  it("writes the time of a validation without quotes, which no quote setting refuses", async () => {
    await run({ argv: ["engine/2026-01-01-0900-probe", "--to", "ready"], cwd: root });

    const written = await readFile(join(root, spec), "utf8");

    expect(written).toMatch(/^validated_at: \d{4}-\d{2}-\d{2}T[\d:.]+Z$/m);
    expect(written).not.toContain("'");
    expect(written).not.toContain('"');
  });

  it("changes only the lines it owns and keeps the body", async () => {
    await run({ argv: ["engine/2026-01-01-0900-probe", "--to", "ready"], cwd: root });

    const written = await readFile(join(root, spec), "utf8");

    expect(written.split("\n").slice(0, 5)).toEqual([
      "---",
      "title: Probe",
      "status: ready",
      "depends_on: []",
      "impacts: []",
    ]);
    expect(written.endsWith("---\n\n# Probe\n")).toBe(true);
  });

  it("names the file when its front matter cannot be patched", async () => {
    await writeFile(
      join(root, spec),
      "---\ntitle: Probe\nstatus: &s draft\ndepends_on: []\nimpacts: []\nalias: *s\n---\n\n# Probe\n",
      "utf8",
    );

    await expect(
      run({ argv: ["engine/2026-01-01-0900-probe", "--to", "ready"], cwd: root }),
    ).rejects.toThrow(
      "engine/iterations/2026-01-01-0900-probe/spec.md: the front matter has a shape this writer cannot patch line by line",
    );
  });
```

"changes only the lines it owns and keeps the body" passes before the implementation too: the
old re-dump happens to keep those lines. It stays, as the guard of the line model.

In `src/commands/init.test.ts`, in "adopts a repository whose default branch is not main, and writes
that branch everywhere", replace `toContain('[trunk, "fix/**"]')` with `toContain("[trunk, fix/**]")`.
Add `import { load } from "js-yaml";` and append:

```ts
describe("the workflow templates", () => {
  beforeEach(async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });
  });

  const workflow = async (name: string) => readFile(join(root, workflows, name), "utf8");

  it("quote nothing that reads the same without quotes", async () => {
    expect(await workflow("ccgh-push.yml")).toContain("branches-ignore: [main, fix/**]");
    expect(await workflow("ccgh-reconcile.yml")).toContain("- cron: 17 6 * * *");
  });

  it("still mean what they meant quoted", async () => {
    const push = load(await workflow("ccgh-push.yml")) as {
      on: { push: { "branches-ignore": string[] } };
    };
    const reconcile = load(await workflow("ccgh-reconcile.yml")) as {
      on: { schedule: Array<{ cron: string }> };
    };

    expect(push.on.push["branches-ignore"]).toEqual(["main", "fix/**"]);
    expect(reconcile.on.schedule[0]?.cron).toBe("17 6 * * *");
  });
});
```

- [ ] **Run it to verify it fails**

Run: `bun test src/model src/bridge/mirror.test.ts src/commands/promote.test.ts src/commands/init.test.ts`
Expected: FAIL — `parseFrontMatter` and `patchFrontMatter` are not exported, the mirror re-dumps the
title and quotes `merged_at`, promote quotes `validated_at`, the templates still quote. The site test
passes already: it pins the behaviour the rest relies on.

- [ ] **Write the implementation**

Replace `src/model/front-matter.ts`:

```ts
import { isDeepStrictEqual } from "node:util";
import matter from "gray-matter";
import { CORE_SCHEMA, dump, load } from "js-yaml";

// CORE_SCHEMA has no timestamp type: an ISO date comes back as the string it was written as, so
// it can be written without the quotes a host's formatter may refuse, here and in CI alike.
const parse = (input: string): Record<string, unknown> =>
  (load(input, { schema: CORE_SCHEMA }) ?? {}) as Record<string, unknown>;

export const parseFrontMatter = (
  text: string,
): { data: Record<string, unknown>; content: string } => {
  const { data, content } = matter(text, { engines: { yaml: parse } });

  return { data: data as Record<string, unknown>, content };
};

const fenced = /^---(\r?\n)([\s\S]*?)^(---(?:\r?\n|$))/m;
const topLevelKey = /^([A-Za-z_][\w-]*)\s*:/;
const blank = /^[ \t]*\r?\n?$/;
// A line at column 0 ends the entry above it, unless it continues a block sequence written
// without indentation, which YAML allows under a key.
const continues = (line: string): boolean => /^[ \t]/.test(line) || /^-( |\r?\n|$)/.test(line);

const render = ({ key, value, newline }: { key: string; value: unknown; newline: string }) =>
  dump({ [key]: value }, { schema: CORE_SCHEMA, quotingType: '"', lineWidth: -1 }).replaceAll(
    "\n",
    newline,
  );

// Only the keys a writer owns are rewritten. Re-dumping the whole front matter would undo, in CI
// where no formatter runs, whatever the host's formatter did locally to every other line.
export const patchFrontMatter = ({
  text,
  set,
}: {
  text: string;
  set: Record<string, unknown>;
}): string => {
  const match = fenced.exec(text);

  if (match?.index !== 0) throw new Error("no front matter to patch");

  const newline = match[1] as string;
  const lines = (match[2] as string).split(/(?<=\n)/).filter((line) => line !== "");
  const startOf = (key: string): number =>
    lines.findIndex((line) => topLevelKey.exec(line)?.[1] === key);
  const endOf = (start: number): number => {
    let end = start + 1;

    while (
      end < lines.length &&
      (continues(lines[end] as string) || blank.test(lines[end] as string))
    ) {
      end += 1;
    }

    while (end > start + 1 && blank.test(lines[end - 1] as string)) end -= 1;

    return end;
  };

  for (const [key, value] of Object.entries(set)) {
    const start = startOf(key);
    const replacement = value === undefined ? [] : [render({ key, value, newline })];

    if (start === -1) lines.push(...replacement);
    else lines.splice(start, endOf(start) - start, ...replacement);
  }

  const patched = `---${newline}${lines.join("")}${match[3]}${text.slice(match[0].length)}`;
  const expected: Record<string, unknown> = { ...parseFrontMatter(text).data };

  for (const [key, value] of Object.entries(set)) {
    if (value === undefined) delete expected[key];
    else expected[key] = value;
  }

  let reread: Record<string, unknown> | undefined;

  try {
    reread = parseFrontMatter(patched).data;
  } catch {
    reread = undefined;
  }

  // The line model covers every file ccgh writes; anything else is refused before it is written.
  if (!isDeepStrictEqual(reread, expected)) {
    throw new Error("the front matter has a shape this writer cannot patch line by line");
  }

  return patched;
};
```

A comment indented under a key that is replaced goes with that key's lines; the data comparison
cannot see it. No file ccgh writes has one.

In `src/model/load.ts`, replace `import matter from "gray-matter";` with
`import { parseFrontMatter } from "./front-matter";`, and `matter(text)` with `parseFrontMatter(text)`.

In `src/commands/promote.ts`, replace the two imports of `gray-matter` and `stringifyFrontMatter`
with `import { patchFrontMatter } from "../model/front-matter";`, and `applyPromotion` with:

```ts
export const applyPromotion = async ({
  root,
  plan,
  actor,
}: {
  root: string;
  plan: PromotionPlan;
  actor: string;
}): Promise<void> => {
  const path = join(root, plan.file);
  const now = new Date().toISOString();
  const set: Record<string, unknown> =
    plan.to === "ready"
      ? { status: plan.to, validated_by: actor, validated_at: now }
      : { status: plan.to, launched_by: actor, launched_at: now, launched_tasks: plan.taskFiles };

  const text = await readFile(path, "utf8");
  let patched: string;

  try {
    patched = patchFrontMatter({ text, set });
  } catch (error) {
    throw new Error(`${plan.file}: ${(error as Error).message}`);
  }

  await writeFile(path, patched, "utf8");
};
```

In `src/bridge/mirror.ts`, replace the imports of `gray-matter` and `stringifyFrontMatter` with
`import { isDeepStrictEqual } from "node:util";` and
`import { parseFrontMatter, patchFrontMatter } from "../model/front-matter";`, and `edit` with:

```ts
// Only the keys the bridge changed are rewritten: every other line keeps what the host's
// formatter made of it, since no formatter runs where the bridge writes.
const edit = async ({
  root,
  file,
  change,
}: {
  root: string;
  file: string;
  change: (data: Record<string, unknown>) => void;
}): Promise<void> => {
  const path = join(root, file);
  const text = await readFile(path, "utf8");
  const before = parseFrontMatter(text).data;
  const after = structuredClone(before);

  change(after);

  const set = Object.fromEntries(
    [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((key) => !isDeepStrictEqual(before[key], after[key]))
      .map((key) => [key, after[key]]),
  );

  if (Object.keys(set).length === 0) return;

  let patched: string;

  try {
    patched = patchFrontMatter({ text, set });
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }

  await writeFile(path, patched, "utf8");
};
```

The `days` workaround goes with the old `edit`: a `date:` line is no longer read as a `Date`, and
the mirror never touches it.

In `src/workflows/ccgh-push.yml`, `branches-ignore: [__BASE__, "fix/**"]` becomes
`branches-ignore: [__BASE__, fix/**]`. In `src/workflows/ccgh-reconcile.yml`,
`- cron: "17 6 * * *"` becomes `- cron: 17 6 * * *`. Then regenerate this repository's copies:

Run: `bun bin/ccgh init --from ./ --no-doctor`
Expected: the two `.github/workflows` files lose the same quotes; `git diff --stat` shows no other
generated file changed.

- [ ] **Run the tests to verify they pass**

Run: `bun test src/model src/bridge/mirror.test.ts src/commands/promote.test.ts src/commands/init.test.ts`
Expected: PASS.

Run: `bun run lint:fix` (it sorts the imports and wraps the lines as Biome wants), then
`bun run verify` and `bun bin/ccgh validate`
Expected: Biome, `tsc --noEmit` and every test pass; `content is valid`.

- [ ] **Commit**

```bash
git add src/model src/commands/promote.ts src/commands/promote.test.ts src/commands/init.test.ts \
  src/bridge/mirror.ts src/bridge/mirror.test.ts src/workflows .github/workflows
git commit -m "Write YAML no quote setting disagrees with"
```
