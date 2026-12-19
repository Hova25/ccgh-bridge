---
title: Write ccgh's own files in the host's format
order: 3
issue: 165
github:
  state: closed
  pr: 170
  merged_at: 2026-12-19T22:03:40Z
  synced_at: 2026-12-19T23:01:29.499Z
---

# Write ccgh's own files in the host's format

`init`, `promote` and `scaffold` pass every file they write through the host's formatter when one
is configured and installed, and say so on stderr when one is configured and cannot run. `init`
compares the formatted text with what is on disk and writes only what differs, so a second run
changes no byte; it formats its `CLAUDE.md` block on its own, never the user's part of the file;
and it writes `ccgh.json` with the host's indentation. These commands run through Bash, which the
hook of task 4 never sees, so they format for themselves.

**Files**

- Modify: `src/format.ts` — `Shape`, `hostFormat` and `warnOnStderr`
- Modify: `src/commands/init.ts` — workflows, `ccgh.json`, the `CLAUDE.md` block and the adoption content
- Modify: `src/commands/init.test.ts`
- Modify: `src/commands/promote.ts` — `applyPromotion` takes a `shape`; `run` builds it
- Modify: `src/commands/promote.test.ts`
- Modify: `src/commands/scaffold.ts` — `write` takes a `shape`; `run` builds it
- Modify: `src/commands/scaffold.test.ts`
- Modify: `tests/host.ts` — `verdict`, the real formatter's own check

**Interfaces**

- Consumes: `formattingOf`, `formatText`, `indentationOf`, `indent` from `src/format.ts` (task 2);
  `hostRepository`, `linkPackage`, `installed` from `tests/host.ts` (task 2); `patchFrontMatter`
  from `src/model/front-matter.ts` (task 1).
- Produces:
  - `type Shape = (input: { file: string; text: string }) => string` in `src/format.ts`
  - `hostFormat({ repository, warn }: { repository: string; warn: (line: string) => void }): Shape`
    in `src/format.ts`, which detects once, warns once for `missing` or `invalid`, warns per file
    for `failed`, and hands back the text unchanged whenever it cannot format
  - `warnOnStderr(line: string): void` in `src/format.ts`
  - `verdict({ root, formatter, files }: { root: string; formatter: Package; files: string[] }): string`
    in `tests/host.ts` — empty when the formatter accepts every file, its output otherwise

- [ ] **Write the failing test**

Append to `tests/host.ts`, adding `import { spawnSync } from "node:child_process";`:

```ts
const checks: Record<Package, (files: string[]) => string[]> = {
  prettier: (files) => [join(installed.prettier, "bin", "prettier.cjs"), "--check", ...files],
  "@biomejs/biome": (files) => [join(installed["@biomejs/biome"], "bin", "biome"), "format", ...files],
};

// The formatter's own verdict, asked the way a host's CI asks it. Biome skips the Markdown and
// YAML it does not format, so every file can be passed to both.
export const verdict = ({
  root,
  formatter,
  files,
}: {
  root: string;
  formatter: Package;
  files: string[];
}): string => {
  const result = spawnSync(process.execPath, checks[formatter](files), {
    cwd: root,
    encoding: "utf8",
  });

  if (result.status === 0) return "";

  return `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() || `exited with ${result.status}`;
};
```

Append to `src/commands/init.test.ts`, adding `linkPackage` and `verdict` from `../../tests/host`:

```ts
describe("ccgh init and the host's formatter", () => {
  // Narrow enough that Prettier rewraps nearly every line ccgh writes, so that an unformatted
  // file cannot pass by accident.
  const narrow = JSON.stringify({ proseWrap: "always", printWidth: 40, singleQuote: true });
  const written = [".github/workflows", "ccgh.json", "CLAUDE.md"];

  const snapshot = async (): Promise<Record<string, string>> => {
    const files = [
      ...(await readdir(join(root, workflows))).map((name) => join(workflows, name)),
      "ccgh.json",
      "CLAUDE.md",
    ];

    return Object.fromEntries(
      await Promise.all(files.map(async (file) => [file, await readFile(join(root, file), "utf8")])),
    );
  };

  const stderrOf = async (action: () => Promise<unknown>): Promise<string> => {
    const original = process.stderr.write.bind(process.stderr);
    let printed = "";

    process.stderr.write = ((chunk: string) => {
      printed += chunk;

      return true;
    }) as typeof process.stderr.write;

    try {
      await action();
    } finally {
      process.stderr.write = original;
    }

    return printed;
  };

  it("writes what the host's Prettier accepts", async () => {
    await writeFile(join(root, ".prettierrc"), narrow, "utf8");
    await linkPackage({ home: root, name: "prettier" });

    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(0);
    expect(verdict({ root, formatter: "prettier", files: written })).toBe("");
  });

  it("writes ccgh.json in Biome's tabs when Biome is configured", async () => {
    await writeFile(join(root, "biome.json"), "{}", "utf8");
    await linkPackage({ home: root, name: "@biomejs/biome" });

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, "ccgh.json"), "utf8")).toStartWith('{\n\t"action"');
    expect(verdict({ root, formatter: "@biomejs/biome", files: ["ccgh.json"] })).toBe("");
  });

  it("indents ccgh.json as the host says even when no formatter can run", async () => {
    await writeFile(join(root, ".editorconfig"), "[*]\nindent_style = tab\n", "utf8");

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, "ccgh.json"), "utf8")).toStartWith('{\n\t"action"');
  });

  it("changes no byte when it runs again", async () => {
    await writeFile(join(root, ".prettierrc"), narrow, "utf8");
    await linkPackage({ home: root, name: "prettier" });
    await run({ diagnose: quiet, argv: [], cwd: root });

    const first = await snapshot();

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await snapshot()).toEqual(first);
  });

  it("formats its block of CLAUDE.md and never the rest of the file", async () => {
    const mine = "# Mine\n\n*   kept exactly as I wrote it, however long this line happens to be\n\n";

    await writeFile(join(root, "CLAUDE.md"), mine, "utf8");
    await writeFile(join(root, ".prettierrc"), narrow, "utf8");
    await linkPackage({ home: root, name: "prettier" });

    await run({ diagnose: quiet, argv: [], cwd: root });

    const instructions = await readFile(join(root, "CLAUDE.md"), "utf8");
    const block = instructions.slice(mine.length).trimStart();

    expect(instructions.startsWith(mine)).toBe(true);
    // The block alone must be what the host's Prettier makes of it: long lines may remain where
    // Prettier keeps them, such as the begin marker and inline code it never breaks.
    await writeFile(join(root, "block.md"), block, "utf8");
    expect(verdict({ root, formatter: "prettier", files: ["block.md"] })).toBe("");
  });

  it("reindents once a ccgh.json an older init wrote in two spaces", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });
    await writeFile(join(root, ".editorconfig"), "[*]\nindent_style = tab\n", "utf8");

    await run({ diagnose: quiet, argv: [], cwd: root });

    const reindented = await readFile(join(root, "ccgh.json"), "utf8");

    expect(reindented).toStartWith('{\n\t"action"');

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, "ccgh.json"), "utf8")).toBe(reindented);
  });

  it("says once that a configured formatter is not installed, and still writes", async () => {
    await writeFile(join(root, ".prettierrc"), "{}", "utf8");

    const printed = await stderrOf(() => run({ diagnose: quiet, argv: [], cwd: root }));

    expect(printed.match(/prettier configured but not installed/g)?.length).toBe(1);
    expect(existsSync(join(root, workflows, "ccgh-push.yml"))).toBe(true);
  });

  it("formats nothing when ccgh.json turns formatting off", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "format": false }\n', "utf8");
    await writeFile(join(root, ".prettierrc"), narrow, "utf8");
    await linkPackage({ home: root, name: "prettier" });

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(verdict({ root, formatter: "prettier", files: written })).not.toBe("");
  });
});
```

In the describe "ccgh init on a repository that has not adopted ccgh", append:

```ts
  it("formats the adoption's content with the formatter of the clone", async () => {
    await writeFile(join(clone, ".prettierrc"), '{ "proseWrap": "always", "printWidth": 40 }', "utf8");
    // The linked formatter must not read as a change in progress, which adoption refuses.
    await writeFile(join(clone, ".gitignore"), "node_modules/\n", "utf8");
    git(["add", ".prettierrc", ".gitignore"]);
    git(["commit", "-q", "-m", "prettier"]);
    git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
    await linkPackage({ home: clone, name: "prettier" });

    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(0);

    const [worktree] = worktrees();

    expect(
      verdict({ root: join(base, "worktrees", worktree as string), formatter: "prettier", files: ["docs"] }),
    ).toBe("");
  });
```

Append to the describe "ccgh promote" of `src/commands/promote.test.ts`, adding `linkPackage` and
`verdict` from `../../tests/host`:

```ts
  it("formats the specification with the host's formatter", async () => {
    await writeFile(join(root, ".prettierrc"), '{ "proseWrap": "always", "printWidth": 40 }', "utf8");
    await linkPackage({ home: root, name: "prettier" });
    await writeFile(
      join(root, spec),
      [
        "---",
        "title: Probe",
        "status: draft",
        "depends_on: []",
        "impacts: []",
        "---",
        "",
        "# Probe",
        "",
        "A paragraph far longer than forty columns, which Prettier rewraps when it is asked to.",
        "",
      ].join("\n"),
      "utf8",
    );

    expect(await run({ argv: ["engine/2026-01-01-0900-probe", "--to", "ready"], cwd: root })).toBe(0);
    expect(verdict({ root, formatter: "prettier", files: [spec] })).toBe("");
  });
```

Append to the describe "ccgh scaffold" of `src/commands/scaffold.test.ts`, adding `writeFile` to
its `node:fs/promises` import and `linkPackage` and `verdict` from `../../tests/host`:

```ts
  it("formats what it writes with the host's formatter", async () => {
    await writeFile(join(root, ".prettierrc"), '{ "proseWrap": "always", "printWidth": 40 }', "utf8");
    await linkPackage({ home: root, name: "prettier" });

    expect(await run({ argv: ["iteration", "engine/probe"], cwd: root })).toBe(0);
    expect(verdict({ root, formatter: "prettier", files: [content] })).toBe("");
  });
```

- [ ] **Run it to verify it fails**

Run: `bun test src/commands/init.test.ts src/commands/promote.test.ts src/commands/scaffold.test.ts`
Expected: FAIL — Prettier refuses what the three commands write, `ccgh.json` is indented with two
spaces, a second `init` rewrites the workflows, nothing says the formatter is missing.

- [ ] **Write the implementation**

Append to `src/format.ts`, adding `relative` and `sep` to its `node:path` import:

```ts
export type Shape = (input: { file: string; text: string }) => string;

export const warnOnStderr = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

// Detected once per command, so that a missing formatter is reported once rather than per file.
// Whatever cannot be formatted is written as it is, and said.
export const hostFormat = ({
  repository,
  warn,
}: {
  repository: string;
  warn: (line: string) => void;
}): Shape => {
  const formatting = formattingOf({ repository });

  if (formatting.status === "missing") {
    warn(
      `ccgh: ${formatting.names.join(" and ")} configured but not installed; files were written unformatted`,
    );
  }

  if (formatting.status === "invalid") warn(formatting.reason);

  return ({ file, text }) => {
    if (formatting.status !== "ready") return text;

    const path = relative(repository, file).split(sep).join("/");
    const result = formatText({ formatters: formatting.formatters, repository, path, text });

    if (result.status === "formatted") return result.text;

    warn(`ccgh: could not format ${path}: ${result.reason}`);

    return text;
  };
};
```

In `src/commands/init.ts`, import `hostFormat`, `indent`, `indentationOf`, `type Shape` and
`warnOnStderr` from `../format`.

`writeInstructions` takes `shape: Shape` and formats its block alone, with `CLAUDE.md` as its path,
so that the user's part of the file never reaches the formatter:

```ts
const writeInstructions = async ({
  repository,
  cwd,
  base,
  shape,
}: {
  repository: string;
  cwd: string;
  base: string;
  shape: Shape;
}): Promise<boolean> => {
  const file = join(repository, "CLAUDE.md");
  const content = relative(repository, contentRoot({ from: cwd }))
    .split(sep)
    .join("/");
  const template = await readFile(instructionsTemplate, "utf8");
  const raw = `${begin}\n\n${template
    .replaceAll("__CONTENT__", content)
    .replaceAll("__BASE__", base)
    .trimEnd()}\n\n${end}`;
  const block = shape({ file, text: `${raw}\n` }).trimEnd();
```

The rest of `writeInstructions` is unchanged.

`install` takes an optional `shape`, so that an adoption detects the formatter once:

```ts
const install = async ({
  argv,
  cwd,
  adopted,
  shape,
}: {
  argv: string[];
  cwd: string;
  adopted?: string;
  shape?: Shape;
}): Promise<number> => {
  const repository = repositoryRoot({ from: cwd });
  const format = shape ?? hostFormat({ repository, warn: warnOnStderr });
```

In its loop over the workflows, replace `await writeFile(destination, `${marker}\n${body}`, "utf8");` with:

```ts
    // Named apart from the `wanted` map this loop reads, which it would otherwise shadow.
    const formatted = format({ file: destination, text: `${marker}\n${body}` });

    // Compared after formatting, so that a second run finds nothing to write.
    if (!existsSync(destination) || (await readFile(destination, "utf8")) !== formatted) {
      await writeFile(destination, formatted, "utf8");
    }
```

Replace the writing of `ccgh.json`, from `const file = join(repository, "ccgh.json");` to the end of
its `if`, with:

```ts
  const file = join(repository, "ccgh.json");
  const existing = existsSync(file) ? await readFile(file, "utf8") : undefined;
  const current = existing === undefined ? {} : JSON.parse(existing);
  const next = {
    ...current,
    action,
    ...(adopted ? { base: adopted } : {}),
    // Written rather than implied, so that a repository reads the setting it runs with.
    language: current.language ?? { refuse: [] },
  };
  const changes =
    current.action !== action ||
    current.language === undefined ||
    (adopted !== undefined && current.base !== adopted);
  // A file exactly as an older `init` wrote it, two spaces and all, carries no choice of the
  // host's: it is reindented once. Any other file with nothing to change is the best evidence of
  // the shape the host wants, and only a formatter that can run may reshape it.
  const legacy = existing === `${JSON.stringify(current, null, 2)}\n`;
  const source =
    changes || legacy
      ? `${JSON.stringify(next, null, indent(indentationOf({ repository })))}\n`
      : (existing as string);
  const reshaped = format({ file, text: source });

  if (reshaped !== existing) await writeFile(file, reshaped, "utf8");
```

Pass the shape on: `const instructed = await writeInstructions({ repository, cwd, base, shape: format });`.

In `adopt`, after `git worktree add`, build the shape on the worktree and use it for both the install
and the adoption's content:

```ts
  const shape = hostFormat({ repository: worktree, warn: warnOnStderr });

  try {
    if ((await install({ argv, cwd: worktree, adopted: base, shape })) !== 0) {
      throw new Error("writing the workflows or CLAUDE.md was refused");
    }

    for (const { file, content: text } of plan.files) {
      const path = join(worktree, content, file);

      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, shape({ file: path, text }), "utf8");
    }
```

In `src/commands/promote.ts`, import `hostFormat`, `type Shape` and `warnOnStderr` from `../format`
and `repositoryRoot` from `../project`. `applyPromotion` gains
`shape = ({ text }: { file: string; text: string }) => text` among its parameters, typed
`shape?: Shape`, and its last line, after the `try`/`catch` task 1 put around
`patchFrontMatter`, becomes:

```ts
  await writeFile(path, shape({ file: path, text: patched }), "utf8");
```

In `run`, replace `await applyPromotion({ root, plan, actor });` with:

```ts
  const shape = hostFormat({ repository: repositoryRoot({ from: cwd }), warn: warnOnStderr });

  await applyPromotion({ root, plan, actor, shape });
```

In `src/commands/scaffold.ts`, import `hostFormat`, `type Shape` and `warnOnStderr` from `../format`
and `repositoryRoot` from `../project`. `write` takes the shape:

```ts
const write = async ({
  root,
  files,
  shape,
}: {
  root: string;
  files: Scaffold[];
  shape: Shape;
}): Promise<void> => {
  for (const { file } of files) {
    if (existsSync(join(root, file)))
      throw new Error(`${file} already exists; refusing to overwrite it`);
  }

  for (const { file, content } of files) {
    const path = join(root, file);

    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, shape({ file: path, text: content }), "utf8");
    process.stdout.write(`${file}\n`);
  }
};
```

At the top of `run`, after `const root = contentRoot({ from: cwd });`, add
`const shape = hostFormat({ repository: repositoryRoot({ from: cwd }), warn: warnOnStderr });`, and
pass `shape` in each of the four calls to `write`.

- [ ] **Run the tests to verify they pass**

Run: `bun test src/commands/init.test.ts src/commands/promote.test.ts src/commands/scaffold.test.ts`
Expected: PASS, including every test that was there before; "leaves ccgh.json alone when it has
nothing to change there" still passes, because no formatter is ready in it.

Run: `bun bin/ccgh init --from ./ --no-doctor`, then `git status --short`
Expected: nothing changed. Only Biome is used here (`biome.json`, and the `lint` script runs it):
Prettier is a development dependency that nothing runs, and so is not counted. Biome formats
`ccgh.json` exactly as it is committed and leaves the workflows and Markdown alone.

Run: `bun run lint:fix` (it sorts the imports and wraps the lines as Biome wants), then
`bun run verify` and `bun bin/ccgh validate`
Expected: Biome, `tsc --noEmit` and every test pass; `content is valid`.

- [ ] **Commit**

```bash
git add src/format.ts src/commands tests/host.ts
git commit -m "Write ccgh's own files in the host's format"
```
