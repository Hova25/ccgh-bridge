---
title: Refuse an empty word
date: 2027-01-02
issue: null
pr: null
---

# Refuse an empty word

`language.refuse` lists the words a repository keeps out of its prose, and a Claude hook refuses a text that holds two different ones.
An entry that matches an empty word, such as `""` or `a|`, was accepted when `ccgh.json` was read, and the empty word counted as one of
the two. With `""` in the list, a single listed word was enough to have a text refused. With `a|`, an ordinary English text was
refused. The message then read `Found: , avec.`, which does not say where the fault is.

Such an entry is now refused when `ccgh.json` is read, and the message names it:

```
ccgh.json: language.refuse[2] "a|" matches an empty word: an entry has to match at least one character
```

The test is whether the entry, read as the hook reads it, finds something in an empty text. `a*`, `(?:)`, `^` and `$` are refused with
the two above. As for an entry that is not a valid expression, `ccgh validate` and CI stop on it, and the hook refuses every call until it
is corrected.

**That test does not see every case.** `(?=-)` and `(?<=\.)` find nothing in an empty text, and an empty word in `text - a. b`. No text
tried beforehand would reveal them all, so these entries are still accepted, and the hook ignores the empty words it finds. What it
looks for besides them is found as before.

One limit stays. An entry that finds an empty word can hide a listed word that begins with a sign at the same place: with `(?=-)` listed
before `-foo`, `-foo` is not found. Listed after, it is.

What changes for a repository that lists words: an entry that matches an empty word has to be corrected or removed, `a` for `a|`. A plain
word is not concerned, and a repository that lists nothing sees no change.

Tried through the real `ccgh validate` and the real hook, before and after, in a throwaway repository on Windows.
