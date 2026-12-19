---
title: Neutral formatting
status: shipped
depends_on: []
impacts:
  - bridge
  - engine
validated_by: unknown
validated_at: "2026-12-19T21:11:28.381Z"
launched_by: unknown
launched_at: "2026-12-19T21:27:33.326Z"
launched_tasks:
  - tasks/01-write-neutral-yaml.md
  - tasks/02-find-and-run-the-host-formatter.md
  - tasks/03-write-ccgh-files-in-the-host-format.md
  - tasks/04-format-what-the-model-writes.md
  - tasks/05-prove-it-against-real-formatters.md
---

# Neutral formatting

## Problem

A repository that adopts ccgh can get a red pull request because of a file that came from ccgh.
The brainstorm records the measurements (Prettier 3.9.6, Biome 2.5.14, 2026-12-19); four causes
remain after the fixes of #131 and #145:

1. **Quotes ccgh's code adds.** js-yaml quotes ISO timestamps (`validated_at`, `launched_at`
   from `promote`; `merged_at`, `synced_at` from the bridge's mirror), because its default schema
   would otherwise read them back as dates. The templates quote `"fix/**"` (`ccgh-push.yml`) and
   `"17 6 * * *"` (`ccgh-reconcile.yml`). Prettier with `singleQuote: true` refuses all of them.
2. **`ccgh.json`'s shape.** `init` writes `JSON.stringify(…, null, 2)`. Biome at its defaults
   refuses it: tabs, and short arrays kept on one line. This repository's own `ccgh.json` shows
   the second point (`"check": ["bun run verify"]`), so indentation alone does not produce what a
   formatter accepts: only the formatter's own output does.
3. **The text the model writes.** Prettier, even at its defaults, formats the code blocks inside
   Markdown: a block written at 100 columns is rewrapped at 80, and requoted under `singleQuote`.
   That body is written with the Write and Edit tools and kept byte for byte by every ccgh writer.
4. **The mirror rewrites what it does not own.** `src/bridge/mirror.ts` and `promote` parse the
   whole front matter and dump it again. In CI, where no formatter runs, that undoes whatever the
   host's formatter did locally to keys the writer never meant to touch: a title holding `: `,
   requoted with single quotes locally, comes back double-quoted. A title longer than 80
   characters comes back folded as `>-` (js-yaml's default `lineWidth`, checked on 2026-12-19).

Telling the host to list ccgh's files in `.prettierignore` (the advice of #131) hides them from
the host's checks. It is withdrawn.

## Goals

The goal, as tropi83 set it: a repository that adopts ccgh never gets a red pull request because
of a file that came from ccgh, whoever wrote that file, and without excluding anything from its
checks.

- **Neutral YAML.** Every front matter is read and written with js-yaml's `CORE_SCHEMA`.
  Timestamps are written unquoted and read back as strings. The workflow templates lose the two
  quotes they do not need. This holds in CI as well as locally, because it is the same code.
- **Writers touch only their own keys.** `promote` and the mirror change the lines of the
  top-level keys they set and leave every other byte of the file as it was.
- **`ccgh.json` follows the host's indentation**: the Biome configuration, then Prettier's, then
  `.editorconfig`; with none of them explicit, tabs when Biome is configured, two spaces otherwise.
- **The host's formatter runs locally on what ccgh writes, and on nothing else**: the files
  `init`, `promote` and `scaffold` write, and every file the model writes or edits inside the
  content directory, through a `PostToolUse` hook. On by default when a formatter is configured
  and installed; `"format": false` in `ccgh.json` turns it off.
- **When ccgh cannot format, it says so**: to the model from the hook, on stderr from a command.
  It never passes in silence.
- **Idempotent.** Running `ccgh init` again changes nothing, whatever the host's formatter.
- **Proved by the real formatters** over a matrix of five host configurations, and the
  documentation site proved to read unquoted timestamps.

## Non-goals

- **Running a formatter in CI.** The bridge's runner has neither the host's dependencies nor a
  reason to install them. Neutral writing and line-level patching are what make CI writes pass.
- **A list of every formatter.** Prettier and Biome are the two a TypeScript project uses, and the
  two the measurements cover. dprint and others can be added later behind the same function.
- **Running the host's `format` script.** A script usually formats the whole repository or refuses
  file arguments, and formatting files ccgh did not write is forbidden.
- **Formatting files outside the content directory that the model writes.** The host's code is
  the host's; its own tooling formats it.
- **Editing `.prettierignore`, `biome.json` or any host configuration.** Never without the user's
  consent, and this iteration never asks.
- **Yarn Plug'n'Play.** With no `node_modules`, the formatter is reported as not installed.
- **The release** of what is already on `main` (the `base` key, `ccgh doctor`). It is separate and
  needs tropi83's agreement.

## Contract

**Reading front matter.** `src/model/front-matter.ts` exports the only parser:

```ts
export const parseFrontMatter = (text: string): { data: Record<string, unknown>; content: string }
```

gray-matter with a js-yaml engine loading with `CORE_SCHEMA`. The validator (`src/model/load.ts`),
`promote` and the mirror all call it. A timestamp, quoted or not, comes back as the same string; the
zod schemas already coerce it (`z.coerce.date()`), so validation does not change. js-yaml 4 replaces
the js-yaml 3 bundled with gray-matter, so `yes` and `no` are read as strings, as YAML 1.2 says.

**Writing front matter.** The same module exports:

```ts
export const patchFrontMatter = ({ text, set }: { text: string; set: Record<string, unknown> }): string
```

- A top-level entry is a line that starts at column 0 with `<key>:`, followed by every line that
  starts with whitespace or with `- `. Blank lines and comments between entries stay where they are.
- For each key of `set`, in order: an entry present is replaced; an absent one is appended before
  the closing `---`; `undefined` removes the entry.
- A replaced or appended entry is `dump({ [key]: value }, { schema: CORE_SCHEMA, quotingType: '"',
  lineWidth: -1 })`: plain scalars wherever YAML allows, double quotes otherwise, never folded.
- The body and every other line are kept byte for byte, line endings included.
- The result is parsed again and compared with the original data plus `set`. When they differ (an
  anchor, a flow mapping at the top level, anything the line model does not cover), it throws and
  nothing is written.

`stringifyFrontMatter` is removed. `promote` sets its six keys (the status, who validated and
when, who launched and when, the launched tasks); the mirror sets the issue number, the pull
request number, the status and the `github` mapping, and owns everything under `github:`. The
mirror's workaround for `date:` read as a `Date` is deleted: nothing reads a `Date` any more, and
the line is not touched.

**Workflow templates.** `ccgh-push.yml` writes `fix/**` and `ccgh-reconcile.yml` writes
`17 6 * * *`, unquoted. `if: "!startsWith(…, '[bot]')"` keeps its quotes: a plain scalar cannot
start with `!`, and both quote settings accept it as it is.

**`ccgh.json`.** The `Configuration` type gains `format?: boolean`. Absent or `true`: automatic.
`false`: ccgh never runs a formatter. Any other value: every command and the hook say
`ccgh.json: format must be true or false` and do not format. `init` never writes the key.

**Indentation of `ccgh.json`**, in `src/format.ts`:

```ts
export type Indentation = { style: "tab" } | { style: "space"; width: number };
export const indentationOf = ({ repository }: { repository: string }): Indentation
```

The first explicit setting wins:

1. The Biome configuration (`biome.json`, `biome.jsonc`, `.biome.json`, `.biome.jsonc`, read as
   JSON with comments): `json.formatter.indentStyle`/`indentWidth`, then
   `formatter.indentStyle`/`indentWidth`.
2. Prettier's, when it is data: `.prettierrc` (JSON or YAML), `.prettierrc.json`, `.json5`,
   `.yaml`, `.yml`, `.toml`, or the `prettier` key of `package.json`: `useTabs`, `tabWidth`. A
   JavaScript or TypeScript configuration cannot be read without running it and is skipped.
3. `.editorconfig` at the repository root: `indent_style`, `indent_size` from the last section
   whose glob is `*`, `*.json`, `ccgh.json`, or a brace list holding one of them.
4. Otherwise tabs when a Biome configuration exists, two spaces when none does.

A width that is not a positive integer counts as absent. This applies whether or not formatting is
on: it is how ccgh writes, before any formatter runs.

**Detecting formatters**, in `src/format.ts`:

```ts
export type Formatter = { name: "prettier" | "biome"; entry: string };
export type Formatting =
  | { status: "off" }
  | { status: "invalid"; reason: string }
  | { status: "none" }
  | { status: "missing"; names: string[] }
  | { status: "ready"; formatters: Formatter[] };

export const formattingOf = ({ repository }: { repository: string }): Formatting
```

- **Configured**, meaning the repository uses the formatter: it configures it or runs it. A
  dependency alone never counts (tropi83's decision, below). Prettier: any configuration file
  Prettier 3 reads (`.prettierrc`, `.prettierrc.{json,json5,yaml,yml,toml,js,cjs,mjs,ts,cts,mts}`,
  `prettier.config.{js,cjs,mjs,ts,cts,mts}`), a `prettier` key in `package.json`, or a command
  running `prettier` in the package scripts, the lint-staged configuration (the `lint-staged` key of
  `package.json`, `.lintstagedrc*`, `lint-staged.config.*`) or a file of `.husky/`. Biome: one of
  its four configuration files, or a command running `biome` in those same places. A command is its
  name standing alone (`npx prettier`, `@biomejs/biome check`), so `eslint-plugin-prettier` or
  `prettier-plugin-astro` does not count. Only the repository root counts.
- **Installed.** The package is under `node_modules/` of the repository root, then of the main
  working tree (the parent of `git rev-parse --path-format=absolute --git-common-dir`), because a
  worktree under `../worktrees/` usually has no `node_modules` of its own. `entry` is the file the
  package's `package.json` names in `bin` (`prettier` → `bin/prettier.cjs`, `@biomejs/biome` →
  `bin/biome`).
- `missing` when something is configured and not installed; `ready` lists the installed ones,
  Prettier first.

**Formatting text**, in `src/format.ts`:

```ts
export type Formatted = { status: "formatted"; text: string; by: string[] } | { status: "failed"; reason: string };
export type Pipe = (input: { command: string; args: string[]; cwd: string; stdin: string }) =>
  { status: number | null; stdout: string; stderr: string };

export const formatText = ({ formatters, repository, path, text, pipe }: {
  formatters: Formatter[]; repository: string; path: string; text: string; pipe?: Pipe;
}): Formatted
```

- `path` is relative to `repository`, with forward slashes: it decides which configuration,
  ignore file and parser apply, and nothing is read from it.
- Each formatter receives the text on stdin and gives it to the next one. It is run by
  `spawnSync(process.execPath, [entry, …])`: the Bun that runs ccgh runs the package's own
  entry point. No shell, so Windows needs no `.cmd`, and the path reaches the formatter as part
  of one `--option=value` argument, never as an option or a command of its own. Working
  directory: `repository`.
  - Prettier: `--no-color --ignore-unknown --stdin-filepath=<path>`. An ignored file comes back as
    it went in. A type it does not know comes back empty (measured with 3.9.6), which counts as
    unchanged, never as an empty file.
  - Biome: `format --colors=off --stdin-file-path=<path>`. When it exits non-zero and prints back
    exactly what it was given, it does not format that kind of file in this repository (Markdown
    and YAML are disabled by default in 2.5): unchanged, not a failure. A real refusal prints
    nothing on stdout.
- Prettier runs before Biome, so on a file both format (JSON) Biome's output stands, which matches
  the order of `indentationOf`.
- `by` names the formatters that changed something. `failed` carries the formatter's name and the
  first lines of its stderr. Every other outcome is `failed` too: a non-zero exit with empty output,
  a crash, a timeout (10 seconds per formatter).

**Where ccgh formats**, only when `formattingOf` is `ready`:

- `init`: every workflow and the content of the adoption iteration are formatted before being
  compared with what is on disk, and written only when they differ. That comparison is what keeps
  a re-run from rewriting anything. Its ccgh block in `CLAUDE.md` is formatted on its own, with
  `CLAUDE.md` as its path, so the user's part of the file is never touched.
- `ccgh.json` is written with `indentationOf`'s indentation, then formatted, and rewritten when a
  key `init` owns changes, when the file is byte for byte what an older `init` wrote (two spaces,
  `JSON.stringify(…, null, 2)`), or when a ready formatter's output differs from the file. The
  second case is the brainstorm's "reindents an existing `ccgh.json` once", and holds with
  `"format": false` too. Otherwise, with no formatter ready and no key to change, it is left as it
  is: the file itself is then the best evidence of what the host wants, and the existing test that
  `init` leaves it alone holds.
- `promote` and `scaffold`: each file they write, after writing it. They run through Bash, which
  the hook does not see.
- Never the mirror, locally or in CI.

When it cannot format, a command writes the file unformatted, prints
`ccgh: could not format <file>: <reason>` on stderr, and keeps the exit code it would have had.
`missing` prints `ccgh: <names> configured but not installed; files were written unformatted` once
per run.

**The hook.** `hooks/hooks.json` gains a `PostToolUse` entry on `Write|Edit`:
`bun "${CLAUDE_PLUGIN_ROOT}/hooks/format.ts"`, with `"timeout": 30`. `hooks/format.ts`:

- reads `tool_input.file_path` (backslashes turned into slashes, as `run.ts` does); does nothing
  when `tool_response` is a string, which means the write failed;
- resolves the repository from the file's own directory, not from the session's, and does nothing
  unless the file is inside that repository's content directory;
- does nothing on `off` and `none`;
- reads the file, calls `formatText`, and writes it back only when it changed.

Output, per the Claude Code hooks reference: exit 0, and

- formatted: `{"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext":
  "ccgh formatted <file> with <by> to match this repository's settings; read it again before
  editing it."}}`;
- unchanged: nothing;
- `failed`, `missing` or `invalid`: `{"decision": "block", "reason": "ccgh could not format <file>:
  <reason>. It was written as is, and this repository's format check may refuse it."}`. The
  write is not undone; `block` puts the reason next to the tool result, where the model reads it.

**Tests.** Prettier 3 becomes a development dependency (granted by tropi83), for the tests only:
nothing here runs it, so this repository stays a Biome host. Biome already is one. The matrix runs
in temporary repositories, each with the formatter installed and these settings:

| Case | Settings |
|---|---|
| Prettier, defaults | `prettier` in `devDependencies`, a script running `prettier --check .`, no configuration |
| Prettier, single quotes | `.prettierrc`: `{"singleQuote": true}` |
| Biome, defaults | `biome.json`: `{}` |
| Biome, spaces | `biome.json`: `{"formatter": {"indentStyle": "space"}}` |
| EditorConfig | `.editorconfig` `[*]` with `indent_style = tab`, Prettier run by a script, no configuration |
| Prettier, dependency only | `prettier` in `devDependencies` and installed, nothing running it |

In each case, with formatting on: adoption by `init`, `promote` to `ready` then `active`,
`scaffold` of an iteration, a task and a fix, a task body holding a 100-column TypeScript block
written through the hook (a recorded `PostToolUse` input), then every mirror writer
(`writeIssueNumbers`, `writePullRequest`, `writeMirror`, `writeCompletion`, `markShipped`) run as CI
runs it, without a formatter. After each step, the real `prettier --check` or `biome format`
accepts every file ccgh wrote, and a second `init` changes no byte. With `"format": false`, what
ccgh's code writes (the model's body aside) still passes every case. The dependency-only host is
ignored: `formattingOf` says `none`, `init` prints nothing about Prettier, `ccgh.json` keeps two
spaces, and the hook leaves the model's body as written.

Backward compatibility, a requirement of tropi83's: each of the first five hosts, formatting on and
off, is also taken as a repository adopted before this iteration, its `ccgh.json` in two spaces,
its workflows with the two quotes, its `validated_at` in double quotes and its `launched_at` in
single quotes. One `init` writes `ccgh.json` and the workflows exactly as a fresh adoption does,
which the host's formatter accepts; it leaves the content alone; the old timestamps read through
the schema as the same instants; `ccgh validate` passes; a second `init` changes no byte; and
`markShipped` patches the specification without touching the quoted lines.

The matrix takes about a minute, so it lives in `tests/formatting-matrix.ts`, a name `bun test`
skips, and runs through `bun run test:matrix`. `verify` runs it before `bun test`: before every
push, in CI, and at every commit, where the hook still appends the staged paths to `bun test`,
`verify`'s last command. No check runs less than before; a commit takes about a minute longer.

The site: a test feeds a specification with an unquoted validation timestamp and a task with an
unquoted merge timestamp under `github:` to Astro's own front matter parser (`parseFrontmatter`
from `@astrojs/internal-helpers/frontmatter`, the function its content loader calls) and then to
the collections' schemas. It expects the same dates as the quoted form. One `ccgh docs --build`
over such a tree is run by hand and its output recorded in the task.

## Failure modes

- **Formatter configured, not installed** (fresh clone, no `bun install`): commands write
  unformatted and say so once; the hook tells the model on every write inside the content
  directory, so the model can tell the person to install the dependencies.
- **The formatter refuses the file** (a Markdown or JSON syntax error): the file stays as written,
  and the model or the person reads the formatter's reason.
- **The formatter hangs**: killed after 10 seconds, reported as a failure; the hook's own timeout of
  30 seconds bounds the rest.
- **`ccgh.json` has `format` set to something else than a boolean**: reported, nothing formatted.
  Nothing guesses what was meant.
- **`patchFrontMatter` meets a front matter its line model does not cover**: it throws before
  writing, with the file's path before the message, including when the patched text no longer
  parses (an anchor whose line was replaced). `promote` fails with it; the mirror's job fails in
  CI. A red job is better
  than a front matter rewritten wrongly.
- **A value ccgh writes needs quotes** (a validator's name holding `: `): written with double
  quotes. Locally the formatter requotes it. Without a formatter, a host with `singleQuote` refuses
  it. The mirror in CI writes only numbers, `null`, `open`/`closed`, status words and timestamps,
  none of which needs quotes.
- **Biome changes what it prints for a disabled language**: the matrix fails on the upgrade that
  changes it, before any consumer sees it.

## Risks

- **The hook adds a process per write in the content directory**: Bun, then one or two formatters,
  a few hundred milliseconds measured with Prettier under Bun. Files outside the content directory
  cost only the hook's start.
- **The hook rewrites a file the model just wrote.** The model is told and asked to read it again.
  An Edit based on the old text would fail and be retried; it cannot corrupt the file.
- **Formatting the `CLAUDE.md` block on its own** can, in theory, differ from formatting the whole
  file, if Markdown around it changes how it is read. The block starts and ends with HTML comments
  on lines of their own, which isolates it.
- **The formatter comes from the main working tree** when the worktree has none, while the
  configuration comes from the worktree. If the branch changes the formatter's version, the
  formatting can differ from what CI checks. It is the same version in the usual case.
- **Detection reads only the repository root.** A monorepo whose Prettier lives in a package
  directory is `none`, and nothing is formatted. Neutral writing still covers what ccgh's code
  writes.
- **`indentationOf` skips JavaScript configurations and EditorConfig globs other than the four
  forms listed.** When the formatter is installed, its output decides anyway. Otherwise the fallback
  can be wrong.
- **`patchFrontMatter` is a line model of YAML, not a YAML editor.** The parse-and-compare check
  makes its mistakes loud instead of silent, and every file ccgh writes stays inside what it
  covers.
- **Importing `@astrojs/internal-helpers`** in a test relies on a transitive dependency of Astro.
  When Astro moves it, the test breaks loudly. It does not pass silently.
- **Repositories adopted before this** see `ccgh.json` and their workflows rewritten once by their
  next `ccgh init`, to the formatter's output and without the two quotes. After that, a re-run
  changes nothing.

## Open questions

None. Settled at the review of this specification, by tropi83: a formatter that is only a
dependency is not used, so Prettier as a development dependency does not make this repository a
Prettier host (the review measured 61 content files Prettier at its defaults would have rewritten).
No `.prettierrc` and no `"format": false` are added here.

Settled here, from the brainstorm's list:

- The key is `format`, a boolean, `true` when absent.
- With Prettier and Biome both configured, both run, each on what it formats; Biome's output
  stands on files both format.
- "Configured" means a configuration file, or a script, lint-staged command or Husky hook that
  runs the formatter, at the root; never a dependency alone. "Installed" means
  the package's `bin` entry resolves from the worktree's or the main working tree's `node_modules`.
  It runs through Bun with no shell.
- Values that need quotes get double quotes; the local formatter requotes them. The mirror never
  writes such a value, and never rewrites a line it does not own.
