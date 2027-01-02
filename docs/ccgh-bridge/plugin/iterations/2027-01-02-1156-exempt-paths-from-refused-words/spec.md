---
title: Exempt paths from refused words
status: active
depends_on: []
impacts:
  - engine
validated_by: tropi83
validated_at: 2027-01-02T14:30:38.300Z
launched_by: tropi83
launched_at: 2027-01-02T14:44:25.204Z
launched_tasks:
  - tasks/01-read-the-paths-of-ccgh-json.md
  - tasks/02-decide-what-a-path-covers.md
  - tasks/03-allow-the-words-there.md
---

# Exempt paths from refused words

## Problem

`language.refuse` lists the words a repository keeps out of its prose, and the Claude hook applies that one list to every `Write` and
`Edit` in the repository. Some files are in the refused language on purpose:

- the translations of an application, `values-fr` and `values-es` in an Android one, or files such as `locales/fr.json`;
- the test data of a project written in English, an invented letter or offer in French under a directory of tests.

On 2027-01-02, with the hook of `main` at `261ec68`, writing either was refused. The refusal offers two ways out: rewriting the
text, which loses it, or changing `language.refuse`, which gives the words up for the whole repository.

## Goals

1. A repository names the paths where the refused words are allowed, in `ccgh.json`.
2. Everywhere else, and in every commit message, the rule refuses what it refused before.
3. A repository that does not set the key sees no change but the wording of the refusal.
4. The same `ccgh.json` exempts the same files for everyone, whatever the system writes between two directories.
5. A link is not a way round the rule.
6. The refusal says that the key exists.

## Non-goals

- **Guessing which files are translations.** Ruled out in the brainstorm: a wrong guess is silent.
- **Different words for different paths.** Nobody has asked for it.
- **Judging what a shell command writes.** `cat > file` and `Set-Content` are not judged by this rule today, and still will not be.
- **A confirmation before `ccgh.json` changes.** Refused for this iteration: the file already holds `check` and `commits`.
  Whether any change to it should be announced is a separate question.
- **Judging the refused words in CI.** It never did.
- **Letters with an accent in the word list.** A defect of its own, repaired by a fix that is merged before this iteration starts.
- **Reporting a path that matches no file.** A path may name what does not exist yet, and a mistyped one shows itself: the write is
  refused.

## Contract

### The setting

`language.except` in `ccgh.json`, optional, a list of paths:

```json
{
  "language": {
    "refuse": ["avec", "pour", "vous"],
    "except": ["app/src/main/res/values-fr", "**/fr.json", "tests/fixtures/fr"]
  }
}
```

Without it, or with an empty list, nothing is exempt. A `null` reads as a missing key, as it does elsewhere. Any other value is
refused when the file is read: `ccgh.json: language.except must be a list of paths`, or
`ccgh.json: language.except[1] must be a string`.

`ccgh init` does not write it, and keeps it when it is there.

### What a path covers

A path is read from the root of the repository that holds the file.

| Written | Covers | Does not cover |
| --- | --- | --- |
| `tests/fixtures/fr` | that file, or that directory and all it holds | `tests/fixtures/french.txt` |
| `tests/fixtures/fr/`, `./tests/fixtures/fr` | the same | |
| `packages/*/locales/fr` | `packages/a/locales/fr/b.json` | `packages/a/b/locales/fr/b.json` |
| `**/fr.json` | `fr.json`, `packages/a/fr.json` | `packages/a/en-fr.json` |
| `app/[lang]/fr.ts` | that file, brackets included | `app/l/fr.ts` |
| `!src` | a file or a directory of that name | everything except `src` |

- `*` stands for any characters within one name, `**` for any number of directories. Every other character is itself.
- `\` reads as `/`, in the list and in the path of the file, on every system: a list written on Windows means the same elsewhere.
- Capitals are ignored on Windows. They count on the other systems.
- An accented letter is the same letter whether it is stored as one character or as a letter and its accent: a disk, an editor and
  a keyboard do not all choose the same form.
- A path that leads out of the repository, such as `../other`, an absolute path and an empty one match nothing.

### When a file is exempt

The hook knows a file by several names: the one given, and the one the disk knows once links are followed. Each is judged by the
`ccgh.json` of the repository that holds it. **The file is exempt only when each of its names is.**

| The file written | Judged as | With `tests/fixtures/fr` exempt |
| --- | --- | --- |
| `tests/fixtures/fr/offer.txt` | itself | allowed |
| `tests/fixtures/fr/out/a.ts`, where `out` links to `src` | itself and `src/a.ts` | refused |
| `alias/offer.txt`, where `alias` links to `tests/fixtures/fr` | itself and `tests/fixtures/fr/offer.txt` | refused, until `alias` is listed |
| `tests/fixtures/fr/../../../src/a.ts` | `src/a.ts` | refused |
| `tests/fixtures/fr/offer.txt` of a worktree | itself, by the `ccgh.json` of the worktree | allowed |

This needs nothing new: the engine already asks each rule about each name, and refuses when one is refused.

### The code

A module, `hooks/exempt.ts`, decides, and reads no disk:

```ts
type Given = {
  // As the hook names it, absolute, or relative to the repository.
  file: string;
  repository: string;
  except: string[];
  // The system whose capitals apply; the one that runs by default.
  platform?: NodeJS.Platform;
};
const isExempt: (given: Given) => boolean;
```

It matches with `Bun.Glob`, after escaping every special character but `*`, and tries the path itself, then the path followed by
`/**`. No dependency is added.

`hooks/rules/enforce-language.ts` asks it once the words are found, and only for a call that names a file. It reads the repository
only when `language.except` holds something, so that no existing test has to describe more than it does.

`src/configuration-file.ts` gains the key, and its name in the list of keys where `null` is dropped.

### What the refusal says

For a file:

```
This repository refuses the words below in its prose.
Found: avec, pour, vous.
Rewrite it. If this file is in that language on purpose, such as a translation, add its path to language.except in ccgh.json.
```

For a commit message, which no path exempts, the last line stays as it is:
`Rewrite it, or change language.refuse in ccgh.json.`

### The README

It documents the key beside `language.refuse`, with three warnings:

- `**/values-*` covers the translations of an Android application and `values-night` with them, which holds no language: name each
  language instead;
- the rule does not judge what a shell command writes;
- an exemption is read in the pull request that adds it, and nothing else stops it.

### Tests

Each is written first, and fails before the code is there.

- `hooks/exempt.test.ts`: the table of paths above, each row both ways, and capitals on Windows, macOS and Linux through `platform`.
- `hooks/rules/enforce-language.test.ts`: an exempt file passes, another is refused, a commit message is refused whatever is exempt,
  and the two forms of the last line.
- `hooks/written-file.test.ts`, through the hook as Claude Code starts it: the table of names above, on real links and a real
  worktree, and another repository that exempts nothing.
- `src/configuration.test.ts`: the key read, `null`, and the two messages. Two existing tests gain lines, the one of nulls and the one
  of messages; they lose none.

No existing test changes what it verifies.

## Failure modes

| What happens | What follows |
| --- | --- |
| A path is mistyped | It exempts nothing. The write is refused, and the refusal names the key |
| `language.except` is not a list of strings | Every command and hook that reads `ccgh.json` stops, with the message above |
| The file is reached by a link that is not listed | Refused, although the directory it leads to is exempt |
| An older ccgh reads the key | It ignores it, and refuses as before |
| Capitals differ from the list, on macOS or Linux | Refused |
| The path of the file cannot be followed | Judged under the name given, which an exempt path may cover |

## Risks

- **Claude can exempt a path itself.** It writes `ccgh.json` without a confirmation, and the refusal now names the key. CI does not
  look at the words, so the reading of the pull request is the only barrier. Accepted in the brainstorm.
- **A wide path silences the rule.** `**` exempts the whole repository. That is what it says, and it is no worse than an empty
  `refuse`.
- **French can still enter an English file through a shell command.** The rule guards against mistakes, not against someone who means
  to get round it.
- **Capitals on macOS.** Its disks usually ignore them, and the rule does not: the same list may allow a write on Windows and refuse
  it there. Refusing is the safe side, and writing the path as the disk does settles it.

## Tried before writing this

A throwaway prototype, run on 2027-01-02 on Windows with Bun 1.5.0:

- through the real entry point of the hook, in real repositories, 22 writes, edits and commits: the two cases of the problem, two
  links, a worktree, a second repository, other capitals, a lower-case drive letter, both forms of an accented letter. Each got the
  answer this specification gives;
- on the function alone, 22 paths, the table above among them, with the expected answer;
- the 46 existing tests of the rule, of the engine and of `ccgh.json` passed unchanged.

Nothing was run on macOS or Linux, where CI will be the first to.

## Open questions

None. Claude settled these, and tropi83 approved them with this specification on 2027-01-02:

1. The name `language.except`.
2. Capitals count on macOS, as on Linux.
3. `\` reads as `/` on every system, not on Windows alone.
4. A path that can match nothing is ignored rather than refused when `ccgh.json` is read: refusing it would stop every command for a
   path that exempts nothing.
5. The version is a minor one, since it adds a key.
