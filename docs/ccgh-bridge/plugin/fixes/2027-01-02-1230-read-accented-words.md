---
title: Read accented words
date: 2027-01-02
issue: null
pr: null
---

# Read accented words

`language.refuse` lists the words a repository keeps out of its prose, and a Claude hook refuses a text that holds two of them. It
looked for the edges of a word with `\b`, which in JavaScript only knows the letters of English. A listed word that begins or ends
with an accented letter, such as `été`, was therefore never found, nor was any word in Cyrillic or in Hindi. The other way round,
`épas` was read as `pas`, so that words nobody listed could have a text refused.

A word now ends where its letters, digits and underscores end, whatever the script. Two more things count:

- **An accent can be stored in two ways**, as one character or as a letter and its accent. They look the same and compare as
  different, so both the list and the text are brought to the first form before they are compared.
- **A combining mark belongs to its word.** In Hindi, `हैं` is `है` and a mark: without this, the longer word would be read as the
  shorter one.

On 16 words in five languages, the former rule was right on 4. Letters, digits and underscores alone gave 13, and the two points
above give 16.

Each entry of the list is a regular expression, which nothing said. One that is not valid, such as `c++`, made the hook refuse every
write and every command of Claude, with nothing to announce it: `ccgh validate` and CI found the file correct. Reading all scripts
takes the Unicode mode of regular expressions, which is stricter, so `a\-b` and `x]` would have joined it. Such an entry is now
refused when `ccgh.json` is read, like any other wrong value, and the message names it:

```
ccgh.json: language.refuse[1] "c++" is not a valid regular expression: nothing to repeat
```

`ccgh validate` and CI therefore stop on it. The hook still refuses every call while the file holds it, as it does for any
`ccgh.json` it cannot use, now with that message. An entry is tried by itself: inside the whole list, a `[` left open closed on what
followed it and passed.

What changes for a repository that lists words:

- accented words that were listed for nothing are now refused, so a text that went through can be refused;
- a text is no longer refused for a piece of a longer word;
- an entry that is not a valid expression has to be corrected: `c\+\+` for `c++`, which JSON writes `"c\\+\\+"`. A plain word, with an
  apostrophe or a hyphen, is not concerned.

A repository that lists nothing sees no change.
