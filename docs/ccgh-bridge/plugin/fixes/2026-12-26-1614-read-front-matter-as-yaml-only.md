---
title: Refuse a front matter that is not YAML
date: 2026-12-26
issue: null
pr: null
---

# Refuse a front matter that is not YAML

The content model says that a document opens with a YAML front matter, but the reader did not
hold documents to it: a front matter marked as another language was accepted, and so was one that
is never closed. ccgh now refuses both.

The first line of a front matter must be exactly `---`. Anything after the dashes, even a space
or the word `yaml`, makes `ccgh validate` report the document:

```text
front matter could not be parsed: only YAML front matter is read, and its first line must be exactly ---
```

A front matter with no closing line used to take the whole file, body included. It is reported too:

```text
front matter could not be parsed: the front matter is never closed: a line of three dashes must end it
```

Windows line endings and a byte order mark are read as before. A document that ccgh wrote needs no
change; one written by hand with something after the opening dashes needs it removed.

`parseFrontMatter`, in `src/model/front-matter.ts`, is the one place where ccgh reads a front
matter: loading, promotion and the mirror all go through it. It splits the document itself and
hands the YAML to `js-yaml`, which was already the parser. The documentation site keeps its own
reader, Astro's, which knows YAML and TOML only.

The `gray-matter` dependency is removed: it had nothing left to do. Ten packages leave `bun.lock`,
itself included, and none enters. Older records still name it, as what was true when they were
written.

Every document of this repository is read, and written back, exactly as before: the two versions
were compared byte for byte. A test keeps it so, by reading each document a second way and by
writing each one back unchanged. In `mirror.test.ts`, the test that checks a day against another
reader now uses Astro's instead of `gray-matter`, and the group that was named after `gray-matter`
has a name of its own.
