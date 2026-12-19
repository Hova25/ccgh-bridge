---
title: Neutral formatting
date: 2026-12-19
participants:
  - tropi83
  - claude
---

# Neutral formatting

## What prompted this

Item 4 of decision 002 was narrowed to a fix that ends every generated workflow with one newline.
That fix was right and is not enough. tropi83 ran Prettier 3 and Biome 2.6 over what ccgh writes:
Prettier with `singleQuote: true` refuses the specification and the workflows, and Biome with an
empty `biome.json` refuses `ccgh.json`, because Biome indents with tabs by default. Both are
common settings, not edge cases. Telling the host to list ccgh's files in `.prettierignore` was
rejected: it hides the files from the host's checks instead of writing them the way the host
wants.

The goal, in tropi83's words: a repository that adopts ccgh never gets a red pull request because
of a file that came from ccgh, whoever wrote that file, and without excluding anything from its
checks.

## What the formatters actually refuse

Measured on 2026-12-19 with Prettier 3.9.6 and Biome 2.5.14, over copies of the files of the
iteration `plugin/2026-12-19-1700-default-branch-and-doctor` as it was shipped.

- **Prettier with `singleQuote`** refuses three kinds of quoted values, and nothing else ccgh's
  code writes:
  - ISO timestamps in front matter: `validated_at`, `launched_at` (written by `promote`),
    `merged_at`, `synced_at` (written by the bridge's mirror in CI). js-yaml quotes them because,
    unquoted, its default schema would read them back as dates.
  - `"fix/**"` in `ccgh-push.yml`.
  - `"17 6 * * *"` in `ccgh-reconcile.yml`.

  All three can be written without quotes. `if: "!startsWith(…, '[bot]')"` in `ccgh-push.yml`
  passes under both quote settings, because Prettier keeps double quotes around a string that
  holds single ones; it has to stay quoted, since a plain scalar cannot start with `!`.
- **Biome** checks neither Markdown nor YAML. Of what ccgh writes, only `ccgh.json` concerns it,
  and it refuses the two-space indentation `init` writes (`JSON.stringify(…, null, 2)`) when
  nothing configures Biome otherwise.
- **Prettier at its defaults refuses a task file** of that same iteration, for a reason that has
  nothing to do with ccgh's code: Prettier formats the code blocks inside Markdown. A TypeScript
  block written at this repository's 100 columns is rewrapped at Prettier's 80, and under
  `singleQuote` its strings are requoted. That body is written by the model, with the Write and
  Edit tools, and the bridge's mirror rewrites only the front matter and keeps the body byte for
  byte. Neutral front matter alone therefore cannot make these files pass.

## Reading timestamps as strings

Considered:

1. Keep quoting, but with the host's quote character, read from its Prettier configuration. It
   fails when that configuration is JavaScript, which cannot be read without running it, and it
   fails in CI, where the bridge writes and nothing reads the host's settings.
2. Run the host's formatter after every write, CI included. The bridge's runner has neither the
   host's dependencies nor any reason to install them.
3. Write timestamps unquoted and read every front matter with js-yaml's `CORE_SCHEMA`, which has
   no date type, so an ISO timestamp comes back as the string it was written as.

**Chosen: 3.** One schema for every reader and writer — the validator, `promote` and the mirror —
so a value has the same type whoever reads it, and the quoting question disappears for every
value that does not need quotes. It is the same code locally and in CI, which is what makes it
hold for what the bridge writes. The mirror's workaround for `date:` read as a `Date` becomes
unnecessary. The workflow templates lose their two unnecessary quotes.

The documentation site reads front matter through Astro's loader, not through ccgh's. It must
still read unquoted timestamps correctly, and a test proves it.

## Indenting ccgh.json

**Chosen:** `ccgh.json` follows the host's indentation, taken from the first explicit setting in
this order: the Biome configuration, then Prettier's, then `.editorconfig`. With none of them
explicit, tabs when Biome is present, since that is Biome's default, and two spaces otherwise.
`init` reindents an existing `ccgh.json` once; running it again changes nothing.

## The text the model writes

Considered:

1. Leave it out of scope: ccgh guarantees only the bytes its own code produces. Rejected by
   tropi83: the file still comes from ccgh's lifecycle, and the host's check still goes red.
2. Format the content tree at commit time. Too late for the model, which never sees what changed,
   and it formats whatever happens to be staged.
3. A `PostToolUse` hook on `Write|Edit`.

**Chosen: 3, as tropi83 specified it.** The hook acts only on files inside ccgh's content
directory, runs the host's formatter on that one file, without a shell, and only locally. When
it cannot format — the formatter is missing, refuses the file, or fails — it says so plainly to
the model instead of letting the write pass in silence.

The same formatting applies to the files ccgh's own commands write locally (`init`, `promote`,
`scaffold`): the host's formatter on those files and on nothing else.

## On by default

Considered: off by default behind a key, or on by default.

**Chosen by tropi83: on by default** when the project has a formatter that is both configured and
installed, with a key in `ccgh.json` to turn it off. A setting nobody knows about protects nobody,
and a host that has a formatter wants its files formatted.

## How it is tested

A matrix of five host configurations — Prettier's defaults, Prettier with `singleQuote`, Biome's
defaults, Biome with spaces, EditorConfig — in which every file ccgh writes through `init`,
`promote` and the bridge's mirror passes each case, checked by the real formatters rather than
by imitations of them. tropi83 agreed to add Prettier as a development dependency for these
tests; Biome is already one.

## Backward compatibility

A repository that already adopted ccgh must not see its files rewritten in a loop when `ccgh init`
runs again: whatever `init` changes, it changes once. Front matter already written with quoted
timestamps stays valid, since a quoted string is read as the same string under `CORE_SCHEMA`.
ccgh never edits `.prettierignore` or the host's formatter configuration without the user's
consent.

## Not settled here

- The name of the `ccgh.json` key that turns formatting off.
- Which formatter runs when the host has both Prettier and Biome configured. Each covers different
  files; the specification decides whether both run on what each owns.
- How the hook recognises "configured and installed" for each formatter, and how it finds the
  formatter's binary without a shell on Windows, macOS and Linux.
- Values that need quotes whatever the schema, such as a title holding `: `. js-yaml writes them
  with double quotes; whether the local formatter is relied on to requote them, or the writer
  picks the host's quote, is for the specification.
- The release of what is already on `main` (the `base` key and `ccgh doctor`) is separate from
  this iteration and is not published without tropi83's agreement.
