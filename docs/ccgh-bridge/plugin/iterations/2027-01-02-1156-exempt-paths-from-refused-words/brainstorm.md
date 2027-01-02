---
title: Exempt paths from refused words
date: 2027-01-02
participants:
  - tropi83
  - claude
---

# Exempt paths from refused words

## What prompted this

`language.refuse` lists the words a repository keeps out of its prose. The Claude hook judges every `Write` and `Edit` in the
repository with that one list, wherever the file is. Some files are in the refused language on purpose, and two cases are real:

- **The translations of an application.** An Android application keeps them in `values-fr` and `values-es`, others in files such as
  `locales/fr.json`. The code around them stays in English.
- **Test data in a project written in English.** Its tests need examples in French, an invented letter or an invented offer, kept in
  the repository under a directory of tests.

French outside any repository is another matter, settled in 1.9.3 (`2027-01-01-1104-leave-files-outside-the-repository`).

Measured on 2027-01-02, with the hook of `main` at `261ec68` in throwaway repositories that refuse a few French words:

- Writing `locales/fr.json` or `docs/fr/index.md` in French is refused, like a French comment in `src/a.ts`.
- The refusal says to rewrite the text or to change `language.refuse`. Neither fits a translation: the first loses it, and the
  second gives the words up for the whole repository.
- The same text written by a shell command goes through: `cat >` with a heredoc and `echo >>` in Bash, `Set-Content` in PowerShell.

The iteration `2026-09-21-1856-adoption` had met the first case. It emptied the default list, so that a repository refuses nothing
unless it asks to. One that does ask still has no way to say where.

## How a repository says it

**Decided by tropi83:** a list of paths in `ccgh.json`, beside the words.

```json
{
  "language": {
    "refuse": ["avec", "pour", "vous"],
    "except": ["app/src/main/res/values-fr", "**/fr.json", "tests/fixtures/fr"]
  }
}
```

It is explicit, it is read again in the pull request that changes it, and a repository that does not set it sees no change.

Rejected:

- **Recognising translation files by their name.** There would be nothing to set, but ccgh would guess. A wrong guess is silent both
  ways, and the second case, test data, has no name to recognise. The rule already holds that which language a repository keeps out
  is its own decision.
- **Different words for different paths.** It can say more, but it changes the shape of a public key for a need nobody has.

Not put to tropi83, and left aside: a marker written in the file itself. JSON takes no comment, and the marker would have to be
there before the first write.

## What a path means

**Decided by tropi83:**

- A path starts at the root of the repository, and a directory covers all it holds.
- Only `*` and `**` are special: `*` stays within one name, `**` crosses directories. Everything else is read as written.
- On Windows, paths are compared with `/` and without regard to capitals.

Bun's own patterns, used as they are, were tried and set traps:

| Written | What `Bun.Glob` does alone |
| --- | --- |
| `locales/fr` | matches nothing inside the directory |
| `!src/**` | exempts everything except `src` |
| `app/[lang]/fr.ts` | reads `[lang]` as one letter, and misses the directory of that name |
| `./locales/**` | matches nothing |

A prototype that escapes every special character but `*`, and lets a directory cover its content, gave the expected answer on the 27
cases tried, the two real ones among them. It is a few lines over `Bun.Glob` and adds no dependency.

One trap stays, and the README has to name it: `**/values-*` covers the translations of an Android application, and `values-night`
with them, which holds no language. Naming each language is safer.

## A file with several names

**Decided by tropi83:** the exemption has to hold for every name of the file, the link and what it leads to.

The hook already judges a file under the name given and under the name the disk knows. With a link `locales/fr/out` that leads to
`src`, a file written through it is both `locales/fr/out/x.ts` and `src/x.ts`. If one exempt name were enough, a link would be a way
round the rule.

## What stays judged

**Decided by tropi83:**

- **The message of a commit**, even one that quotes a translation: it names no file, and it is prose of the repository.
- **The refusal names `except`** for a text that is in the refused language on purpose.

## No confirmation on `ccgh.json`

Claude can change `ccgh.json` without being asked anything, so it can exempt a path itself. Tried on the hook: it goes through.

Asking for a confirmation was offered to tropi83, who **refused it for this iteration**: the file already holds `check` and
`commits`, so protecting `except` alone would protect nothing. The reading of the pull request and CI are the barrier. Whether any
change to `ccgh.json` should be announced first is a question of its own, and it is in the queue.

CI does not judge the refused words: it sees a change to `ccgh.json`, not French in a file.

## The limit that stays

What a shell command writes is not judged by this rule, in an exempt path or elsewhere. This iteration does not change that, and the
README and the release notes have to say it.

## Not settled here

- **Capitals on macOS.** Its disks usually ignore them too. Compared exactly there, a path written in other capitals than the list
  stays refused, which is the safe side. To settle in the specification.
- **A path that can match nothing**, such as `../elsewhere`, an absolute path or an empty one: refused when `ccgh.json` is read, or
  ignored. To settle in the specification.
- **Letters with an accent.** The rule does not know them: a listed `été` is never found, and `épas` counts as `pas`. It is a defect of
  its own, repaired by a fix that goes before this iteration, in the same file.
- **Announcing every change to `ccgh.json`**, as said above.
