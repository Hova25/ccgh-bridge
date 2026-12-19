---
title: Find and run the host's formatter
order: 2
issue: 164
github:
  state: closed
  pr: 169
  merged_at: 2026-12-19T21:46:17Z
  synced_at: 2026-12-19T23:01:29.500Z
---

# Find and run the host's formatter

`src/format.ts` answers three questions about a repository: which indentation its `ccgh.json`
should have, which formatter it has configured and installed, and what that formatter makes of a
given text. It runs Prettier and Biome through the Bun that runs ccgh, on stdin, with no shell, and
classifies every outcome so that nothing is wiped or passed in silence. Nothing calls it yet: the
commands and the hook come in tasks 3 and 4. It is a task of its own because both depend on it, and
it can be judged on its tests against the real formatters.

A repository uses a formatter when it configures it or runs it, never because it merely depends on
it (tropi83's decision at the review of the specification). Prettier: one of its configuration
files, a `prettier` key in `package.json`, or a command that runs `prettier` in the package scripts,
the lint-staged configuration (in `package.json` or its own file) or a Husky hook. Biome: one of
its four configuration files, or a command that runs `biome` in those same places. This repository
takes Prettier as a development dependency for its tests only, and so is not a Prettier host.

**Files**

- Create: `src/format.ts`
- Create: `src/format.test.ts`
- Create: `tests/host.ts` — temporary host repositories with ccgh's own Prettier or Biome linked in
- Modify: `src/configuration.ts` — `format?: boolean` in `Configuration`
- Modify: `package.json`, `bun.lock` — Prettier 3 as a development dependency (granted by tropi83)

**Interfaces**

- Consumes: `configuration({ from })` from `src/configuration.ts`.
- Produces, in `src/format.ts`:
  - `type Indentation = { style: "tab" } | { style: "space"; width: number }`
  - `indentationOf({ repository }: { repository: string }): Indentation`
  - `indent(indentation: Indentation): string` — `"\t"` or that many spaces, for `JSON.stringify`
  - `type Formatter = { name: "prettier" | "biome"; entry: string }`
  - `type Formatting` — `off`, `invalid` (`reason`), `none`, `missing` (`names`), `ready` (`formatters`)
  - `formattingOf({ repository }: { repository: string }): Formatting`
  - `type Pipe = (input: { command: string; args: string[]; cwd: string; stdin: string }) => { status: number | null; stdout: string; stderr: string }`
    and `spawnPipe: Pipe`
  - `type Formatted = { status: "formatted"; text: string; by: string[] } | { status: "failed"; reason: string }`
  - `formatText({ formatters, repository, path, text, pipe }: { formatters: Formatter[]; repository: string; path: string; text: string; pipe?: Pipe }): Formatted`
- Produces, in `tests/host.ts`:
  - `type Package = "prettier" | "@biomejs/biome"`, and `installed: Record<Package, string>`
  - `linkPackage({ home, name }: { home: string; name: Package }): Promise<void>`
  - `hostRepository({ files, install }: { files?: Record<string, string>; install?: Package[] }): Promise<string>`

- [ ] **Write the failing test**

Add the dependency first, so that the test can run the real Prettier:

Run: `bun add --dev prettier@^3`
Expected: `package.json` lists `prettier` under `devDependencies`; `bun.lock` changes.

Create `tests/host.ts`:

```ts
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ccgh = fileURLToPath(new URL("..", import.meta.url));

// Linked rather than installed: a host repository runs exactly the versions ccgh's own lockfile
// pins, and a test costs no download.
export const installed = {
  prettier: join(ccgh, "node_modules", "prettier"),
  "@biomejs/biome": join(ccgh, "node_modules", "@biomejs", "biome"),
};

export type Package = keyof typeof installed;

export const linkPackage = async ({ home, name }: { home: string; name: Package }) => {
  const target = join(home, "node_modules", name);

  await mkdir(dirname(target), { recursive: true });
  // A junction needs no privilege on Windows; elsewhere the type is ignored.
  await symlink(installed[name], target, "junction");
};

export const hostRepository = async ({
  files = {},
  install = [],
}: {
  files?: Record<string, string>;
  install?: Package[];
}): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ccgh-host-"));

  await mkdir(join(root, ".git"));

  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), text, "utf8");
  }

  for (const name of install) await linkPackage({ home: root, name });

  return root;
};
```

Create `src/format.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostRepository as repository, installed } from "../tests/host";
import { formatText, formattingOf, indentationOf, type Pipe } from "./format";

const ready = (root: string) => {
  const formatting = formattingOf({ repository: root });

  if (formatting.status !== "ready") throw new Error(`expected ready, got ${formatting.status}`);

  return formatting.formatters;
};

describe("indentationOf", () => {
  it("takes two spaces when nothing says otherwise", async () => {
    expect(indentationOf({ repository: await repository({}) })).toEqual({
      style: "space",
      width: 2,
    });
  });

  it("takes tabs when Biome is configured without saying, since that is its default", async () => {
    const root = await repository({ files: { "biome.json": "{}" } });

    expect(indentationOf({ repository: root })).toEqual({ style: "tab" });
  });

  it("reads Biome's JSON setting before its general one, comments allowed", async () => {
    const root = await repository({
      files: {
        "biome.jsonc": `{
          // the project's choice
          "formatter": { "indentStyle": "tab" },
          "json": { "formatter": { "indentStyle": "space", "indentWidth": 4 } },
        }`,
      },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "space", width: 4 });
  });

  it("reads Prettier's data configuration when Biome says nothing", async () => {
    const root = await repository({ files: { ".prettierrc": "useTabs: true\n" } });

    expect(indentationOf({ repository: root })).toEqual({ style: "tab" });
  });

  it("reads Prettier's key in package.json", async () => {
    const root = await repository({
      files: { "package.json": JSON.stringify({ prettier: { tabWidth: 4 } }) },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "space", width: 4 });
  });

  it("falls back to .editorconfig, the last matching section winning", async () => {
    const root = await repository({
      files: {
        ".editorconfig":
          "root = true\n\n[*]\nindent_style = space\n\n[*.json]\nindent_style = tab\n",
      },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "tab" });
  });

  it("ignores .editorconfig sections that do not cover ccgh.json", async () => {
    const root = await repository({ files: { ".editorconfig": "[*.md]\nindent_style = tab\n" } });

    expect(indentationOf({ repository: root })).toEqual({ style: "space", width: 2 });
  });
});

describe("formattingOf", () => {
  it("is none when nothing is configured", async () => {
    expect(formattingOf({ repository: await repository({}) })).toEqual({ status: "none" });
  });

  it("is off when ccgh.json says so, whatever is installed", async () => {
    const root = await repository({
      files: { "ccgh.json": '{ "format": false }', ".prettierrc": "{}" },
      install: ["prettier"],
    });

    expect(formattingOf({ repository: root })).toEqual({ status: "off" });
  });

  it("refuses a format key that is not a boolean instead of guessing", async () => {
    const root = await repository({ files: { "ccgh.json": '{ "format": "no" }' } });

    expect(formattingOf({ repository: root })).toEqual({
      status: "invalid",
      reason: "ccgh.json: format must be true or false",
    });
  });

  it("is missing when a formatter is configured but not installed", async () => {
    const root = await repository({ files: { ".prettierrc": "{}" } });

    expect(formattingOf({ repository: root })).toEqual({ status: "missing", names: ["prettier"] });
  });

  it("ignores a formatter that is only a dependency, which nothing runs", async () => {
    const root = await repository({
      files: { "package.json": JSON.stringify({ devDependencies: { prettier: "^3" } }) },
      install: ["prettier"],
    });

    expect(formattingOf({ repository: root })).toEqual({ status: "none" });
  });

  it("counts a package script that runs Prettier", async () => {
    const root = await repository({
      files: {
        "package.json": JSON.stringify({ scripts: { "format:check": "prettier --check ." } }),
      },
      install: ["prettier"],
    });

    expect(ready(root).map(({ name }) => name)).toEqual(["prettier"]);
  });

  it("counts a lint-staged command, in package.json or in its own file", async () => {
    const inManifest = await repository({
      files: { "package.json": JSON.stringify({ "lint-staged": { "*.md": "prettier --write" } }) },
      install: ["prettier"],
    });
    const inFile = await repository({
      files: {
        ".lintstagedrc.json": JSON.stringify({ "*": ["npx @biomejs/biome format --write"] }),
      },
      install: ["@biomejs/biome"],
    });

    expect(ready(inManifest).map(({ name }) => name)).toEqual(["prettier"]);
    expect(ready(inFile).map(({ name }) => name)).toEqual(["biome"]);
  });

  it("counts a Husky hook that runs the formatter", async () => {
    const root = await repository({
      files: { ".husky/pre-commit": "bunx prettier --check .\n" },
      install: ["prettier"],
    });

    expect(ready(root).map(({ name }) => name)).toEqual(["prettier"]);
  });

  it("does not take a plugin's name for the formatter", async () => {
    const root = await repository({
      files: {
        "package.json": JSON.stringify({
          scripts: {
            lint: "eslint --plugin eslint-plugin-prettier .",
            site: "prettier-plugin-astro",
          },
        }),
      },
      install: ["prettier"],
    });

    expect(formattingOf({ repository: root })).toEqual({ status: "none" });
  });

  it("takes tabs when a script runs Biome with no configuration, since that is its default", async () => {
    const root = await repository({
      files: { "package.json": JSON.stringify({ scripts: { lint: "biome check" } }) },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "tab" });
  });

  it("lists Prettier before Biome when both are ready", async () => {
    const root = await repository({
      files: { ".prettierrc": "{}", "biome.json": "{}" },
      install: ["prettier", "@biomejs/biome"],
    });

    expect(ready(root).map(({ name }) => name)).toEqual(["prettier", "biome"]);
  });

  it("finds the formatter in the clone when a worktree has no node_modules", async () => {
    const clone = await mkdtemp(join(tmpdir(), "format-clone-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: clone, stdio: "ignore" });

    git("init", "-q");
    await writeFile(join(clone, ".prettierrc"), "{}", "utf8");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
    await mkdir(join(clone, "node_modules"), { recursive: true });
    await symlink(installed.prettier, join(clone, "node_modules", "prettier"), "junction");

    const worktree = join(await mkdtemp(join(tmpdir(), "format-worktrees-")), "w");

    git("worktree", "add", "-q", worktree);

    expect(ready(worktree).map(({ name }) => name)).toEqual(["prettier"]);
  });
});

describe("formatText", () => {
  it("formats with the host's Prettier settings", async () => {
    const root = await repository({
      files: { ".prettierrc": '{"singleQuote": true}' },
      install: ["prettier"],
    });

    expect(
      formatText({ formatters: ready(root), repository: root, path: "a.yml", text: 'a: "x: y"\n' }),
    ).toEqual({ status: "formatted", text: "a: 'x: y'\n", by: ["prettier"] });
  });

  it("formats ccgh.json with Biome's defaults", async () => {
    const root = await repository({ files: { "biome.json": "{}" }, install: ["@biomejs/biome"] });
    const text = `${JSON.stringify({ check: ["bun test"], action: "./" }, null, 2)}\n`;

    expect(
      formatText({ formatters: ready(root), repository: root, path: "ccgh.json", text }),
    ).toEqual({
      status: "formatted",
      text: '{\n\t"check": ["bun test"],\n\t"action": "./"\n}\n',
      by: ["biome"],
    });
  });

  it("leaves a file Biome does not format here as it was", async () => {
    const root = await repository({ files: { "biome.json": "{}" }, install: ["@biomejs/biome"] });
    const text = "# Title\n\n*  item\n";

    expect(formatText({ formatters: ready(root), repository: root, path: "a.md", text })).toEqual({
      status: "formatted",
      text,
      by: [],
    });
  });

  it("leaves a file Prettier ignores as it was", async () => {
    const root = await repository({
      files: { ".prettierrc": "{}", ".prettierignore": "a.md\n" },
      install: ["prettier"],
    });
    const text = "*  item\n";

    expect(formatText({ formatters: ready(root), repository: root, path: "a.md", text })).toEqual({
      status: "formatted",
      text,
      by: [],
    });
  });

  it("leaves a file type Prettier does not know as it was, never empty", async () => {
    const root = await repository({ files: { ".prettierrc": "{}" }, install: ["prettier"] });

    expect(
      formatText({ formatters: ready(root), repository: root, path: "a.unknown", text: "x\n" }),
    ).toEqual({ status: "formatted", text: "x\n", by: [] });
  });

  it("reports the formatter's refusal", async () => {
    const root = await repository({ files: { "biome.json": "{}" }, install: ["@biomejs/biome"] });
    const result = formatText({
      formatters: ready(root),
      repository: root,
      path: "ccgh.json",
      text: '{"a": \n',
    });

    expect(result.status).toBe("failed");
    expect(result.status === "failed" && result.reason).toStartWith("biome: ");
  });

  it("reports a formatter that could not finish", () => {
    const silent: Pipe = () => ({ status: null, stdout: "", stderr: "" });

    expect(
      formatText({
        formatters: [{ name: "prettier", entry: "/nowhere" }],
        repository: "/r",
        path: "a.md",
        text: "x\n",
        pipe: silent,
      }),
    ).toEqual({
      status: "failed",
      reason: "prettier: did not finish within 10 seconds or could not start",
    });
  });

  it("passes the path as one argument, so a name never becomes an option or a command", () => {
    let seen: string[] = [];
    const recording: Pipe = ({ args, stdin }) => {
      seen = args;

      return { status: 0, stdout: stdin, stderr: "" };
    };

    formatText({
      formatters: [{ name: "prettier", entry: "/p" }],
      repository: "/r",
      path: "docs/-x $(touch y).md",
      text: "x\n",
      pipe: recording,
    });

    expect(seen).toEqual([
      "/p",
      "--no-color",
      "--ignore-unknown",
      "--stdin-filepath=docs/-x $(touch y).md",
    ]);
  });
});
```

- [ ] **Run it to verify it fails**

Run: `bun test src/format.test.ts`
Expected: FAIL — `./format` does not exist.

- [ ] **Write the implementation**

In `src/configuration.ts`, add `format?: boolean;` to `Configuration`, after `check`.

Create `src/format.ts`:

```ts
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { load } from "js-yaml";
import { configuration } from "./configuration";

export type Indentation = { style: "tab" } | { style: "space"; width: number };

export type Formatter = { name: "prettier" | "biome"; entry: string };

export type Formatting =
  | { status: "off" }
  | { status: "invalid"; reason: string }
  | { status: "none" }
  | { status: "missing"; names: string[] }
  | { status: "ready"; formatters: Formatter[] };

export type Formatted =
  | { status: "formatted"; text: string; by: string[] }
  | { status: "failed"; reason: string };

export type Pipe = (input: { command: string; args: string[]; cwd: string; stdin: string }) => {
  status: number | null;
  stdout: string;
  stderr: string;
};

const biomeFiles = ["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"];

const prettierFiles = [
  ".prettierrc",
  ...["json", "json5", "yaml", "yml", "toml", "js", "cjs", "mjs", "ts", "cts", "mts"].map(
    (extension) => `.prettierrc.${extension}`,
  ),
  ...["js", "cjs", "mjs", "ts", "cts", "mts"].map((extension) => `prettier.config.${extension}`),
];

const packages = { prettier: "prettier", biome: "@biomejs/biome" } as const;

const textOf = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, "utf8") : null;

const attempt = <T>(read: () => T): T | undefined => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

const manifestOf = ({ repository }: { repository: string }): Record<string, unknown> => {
  const text = textOf(join(repository, "package.json"));

  return (text === null ? undefined : attempt(() => JSON.parse(text))) ?? {};
};

const lintStagedFiles = [
  ".lintstagedrc",
  ...["json", "yaml", "yml", "js", "cjs", "mjs", "ts", "cts", "mts"].map(
    (extension) => `.lintstagedrc.${extension}`,
  ),
  ...["js", "cjs", "mjs", "ts", "cts", "mts"].map((extension) => `lint-staged.config.${extension}`),
];

// What the repository runs: its package scripts, its lint-staged commands and its Husky hooks,
// read as text, since a command is recognised by its name wherever it appears in them.
const commandsOf = ({ repository }: { repository: string }): string[] => {
  const manifest = manifestOf({ repository });
  const scripts = Object.values((manifest.scripts as Record<string, unknown> | undefined) ?? {});
  const husky = join(repository, ".husky");
  const hooks = existsSync(husky)
    ? readdirSync(husky, { withFileTypes: true })
        .filter((item) => item.isFile())
        .map((item) => textOf(join(husky, item.name)))
    : [];

  return [
    ...scripts.filter((script): script is string => typeof script === "string"),
    ...(manifest["lint-staged"] === undefined ? [] : [JSON.stringify(manifest["lint-staged"])]),
    ...lintStagedFiles.map((name) => textOf(join(repository, name))),
    ...hooks,
  ].filter((text): text is string => text !== null);
};

// The name standing alone, as a shell or a package runner reads it: `eslint-plugin-prettier` and
// `prettier-plugin-astro` do not run Prettier, `npx @biomejs/biome check` runs Biome.
const calls = ({ repository, command }: { repository: string; command: string }): boolean => {
  const pattern = new RegExp(`(?:^|[\\s"'\`;&|(/])${command}(?=$|[\\s"'\`;&|)])`, "m");

  return commandsOf({ repository }).some((text) => pattern.test(text));
};

const biomeConfiguration = ({ repository }: { repository: string }): string | undefined =>
  biomeFiles.find((name) => existsSync(join(repository, name)));

const prettierConfigured = ({ repository }: { repository: string }): boolean =>
  prettierFiles.some((name) => existsSync(join(repository, name))) ||
  "prettier" in manifestOf({ repository }) ||
  calls({ repository, command: "prettier" });

const biomeConfigured = ({ repository }: { repository: string }): boolean =>
  biomeConfiguration({ repository }) !== undefined || calls({ repository, command: "biome" });

const asIndentation = ({
  tabs,
  width,
}: {
  tabs: boolean | undefined;
  width: unknown;
}): Indentation | undefined => {
  if (tabs === true) return { style: "tab" };

  const size = Number.isInteger(width) && (width as number) > 0 ? (width as number) : undefined;

  if (tabs === false) return { style: "space", width: size ?? 2 };

  return size === undefined ? undefined : { style: "space", width: size };
};

const fromBiome = ({ repository }: { repository: string }): Indentation | undefined => {
  const name = biomeConfiguration({ repository });
  const text = name ? textOf(join(repository, name)) : null;
  const settings = text === null ? undefined : attempt(() => Bun.JSONC.parse(text));
  const read = (scope: unknown): Indentation | undefined => {
    const formatter = (scope as { formatter?: { indentStyle?: unknown; indentWidth?: unknown } })
      ?.formatter;

    if (!formatter) return undefined;

    const style = formatter.indentStyle;

    return asIndentation({
      tabs: style === "tab" ? true : style === "space" ? false : undefined,
      width: formatter.indentWidth,
    });
  };

  return read((settings as { json?: unknown } | undefined)?.json) ?? read(settings);
};

// A JavaScript or TypeScript configuration can only be read by running it, which ccgh will not do
// to decide an indentation.
const prettierData = ({ repository }: { repository: string }): unknown => {
  const parsers: Array<[string, (text: string) => unknown]> = [
    [".prettierrc", (text) => load(text)],
    [".prettierrc.json", (text) => JSON.parse(text)],
    [".prettierrc.json5", (text) => Bun.JSON5.parse(text)],
    [".prettierrc.yaml", (text) => load(text)],
    [".prettierrc.yml", (text) => load(text)],
    [".prettierrc.toml", (text) => Bun.TOML.parse(text)],
  ];

  for (const [name, parse] of parsers) {
    const text = textOf(join(repository, name));

    if (text !== null) return attempt(() => parse(text));
  }

  return manifestOf({ repository }).prettier;
};

const fromPrettier = ({ repository }: { repository: string }): Indentation | undefined => {
  const settings = prettierData({ repository }) as { useTabs?: unknown; tabWidth?: unknown };

  if (!settings || typeof settings !== "object") return undefined;

  return asIndentation({
    tabs: typeof settings.useTabs === "boolean" ? settings.useTabs : undefined,
    width: settings.tabWidth,
  });
};

const coversConfiguration = (glob: string): boolean => {
  const choices = /^\{(.*)\}$/.exec(glob)?.[1]?.split(",") ?? [glob];

  return choices.some((choice) => ["*", "*.json", "ccgh.json"].includes(choice.trim()));
};

const fromEditorconfig = ({ repository }: { repository: string }): Indentation | undefined => {
  const text = textOf(join(repository, ".editorconfig"));

  if (text === null) return undefined;

  let applies = false;
  let style: string | undefined;
  let size: string | undefined;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const section = /^\[(.*)\]$/.exec(line);

    if (section) {
      applies = coversConfiguration(section[1] as string);
      continue;
    }

    const pair = /^([\w-]+)\s*=\s*(.*?)\s*$/.exec(line);

    if (!applies || !pair) continue;

    if (pair[1] === "indent_style") style = pair[2]?.toLowerCase();
    if (pair[1] === "indent_size") size = pair[2];
  }

  return asIndentation({
    tabs: style === "tab" ? true : style === "space" ? false : undefined,
    width: size === undefined ? undefined : Number(size),
  });
};

export const indentationOf = ({ repository }: { repository: string }): Indentation =>
  fromBiome({ repository }) ??
  fromPrettier({ repository }) ??
  fromEditorconfig({ repository }) ??
  (biomeConfigured({ repository }) ? { style: "tab" } : { style: "space", width: 2 });

export const indent = (indentation: Indentation): string =>
  indentation.style === "tab" ? "\t" : " ".repeat(indentation.width);

// A worktree under ../worktrees/ usually has no node_modules of its own; the clone it belongs to
// does.
const homesOf = ({ repository }: { repository: string }): string[] => {
  const common = attempt(() =>
    execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd: repository,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim(),
  );

  return [...new Set([repository, ...(common ? [dirname(common)] : [])])];
};

const entryOf = ({
  name,
  homes,
}: {
  name: Formatter["name"];
  homes: string[];
}): string | undefined => {
  for (const home of homes) {
    const directory = join(home, "node_modules", packages[name]);
    const text = textOf(join(directory, "package.json"));
    const bin = text === null ? undefined : attempt(() => JSON.parse(text).bin);
    const relative = typeof bin === "string" ? bin : (bin as Record<string, string>)?.[name];
    const entry = relative ? join(directory, relative) : undefined;

    if (entry && existsSync(entry)) return entry;
  }

  return undefined;
};

export const formattingOf = ({ repository }: { repository: string }): Formatting => {
  let setting: unknown;

  try {
    setting = configuration({ from: repository }).format;
  } catch (error) {
    return { status: "invalid", reason: (error as Error).message };
  }

  if (setting === false) return { status: "off" };

  if (setting !== undefined && setting !== true) {
    return { status: "invalid", reason: "ccgh.json: format must be true or false" };
  }

  const configured: Formatter["name"][] = [
    ...(prettierConfigured({ repository }) ? (["prettier"] as const) : []),
    ...(biomeConfigured({ repository }) ? (["biome"] as const) : []),
  ];

  if (configured.length === 0) return { status: "none" };

  const homes = homesOf({ repository });
  const found = configured.map((name) => ({ name, entry: entryOf({ name, homes }) }));
  const missing = found.filter(({ entry }) => entry === undefined).map(({ name }) => name);

  if (missing.length > 0) return { status: "missing", names: missing };

  return { status: "ready", formatters: found as Formatter[] };
};

export const spawnPipe: Pipe = ({ command, args, cwd, stdin }) => {
  const result = spawnSync(command, args, {
    cwd,
    input: stdin,
    encoding: "utf8",
    timeout: 10_000,
    windowsHide: true,
  });

  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};

const argumentsOf = ({ formatter, path }: { formatter: Formatter; path: string }): string[] =>
  formatter.name === "prettier"
    ? [formatter.entry, "--no-color", "--ignore-unknown", `--stdin-filepath=${path}`]
    : [formatter.entry, "format", "--colors=off", `--stdin-file-path=${path}`];

const firstLines = (text: string): string => text.trim().split(/\r?\n/).slice(0, 5).join("\n");

// `path` is relative to the repository, with forward slashes: it decides which configuration,
// ignore file and parser apply, and nothing is read from it.
export const formatText = ({
  formatters,
  repository,
  path,
  text,
  pipe = spawnPipe,
}: {
  formatters: Formatter[];
  repository: string;
  path: string;
  text: string;
  pipe?: Pipe;
}): Formatted => {
  let current = text;
  const by: string[] = [];

  for (const formatter of formatters) {
    const result = pipe({
      command: process.execPath,
      args: argumentsOf({ formatter, path }),
      cwd: repository,
      stdin: current,
    });

    // Prettier answers nothing at all for a file type it does not know.
    if (result.status === 0 && result.stdout === "" && current !== "") continue;

    if (result.status === 0) {
      if (result.stdout !== current) by.push(formatter.name);

      current = result.stdout;
      continue;
    }

    // Biome knows Markdown and YAML but formats neither by default: it hands the text back
    // unchanged and exits 1. A real refusal prints nothing on stdout.
    if (formatter.name === "biome" && result.status !== null && result.stdout === current) continue;

    const reason =
      firstLines(result.stderr) ||
      (result.status === null
        ? "did not finish within 10 seconds or could not start"
        : `exited with ${result.status} and printed nothing`);

    return { status: "failed", reason: `${formatter.name}: ${reason}` };
  }

  return { status: "formatted", text: current, by };
};
```

- [ ] **Run the tests to verify they pass**

Run: `bun test src/format.test.ts`
Expected: PASS, 22 tests. A run of this code against Prettier 3.9.6 and Biome 2.5.14 under Bun
1.5.0 on Windows took under three seconds.

Run: `bun run lint:fix` (it sorts the imports and wraps the lines as Biome wants), then
`bun run verify`
Expected: Biome, `tsc --noEmit` and every test pass.

- [ ] **Commit**

```bash
git add src/format.ts src/format.test.ts src/configuration.ts tests/host.ts package.json bun.lock
git commit -m "Find and run the host's formatter"
```
