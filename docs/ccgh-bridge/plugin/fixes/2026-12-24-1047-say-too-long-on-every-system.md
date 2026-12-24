---
title: Say that the path is too long on Linux and macOS too, and try it there
date: 2026-12-24
issue: null
pr: null
---

# Say that the path is too long on Linux and macOS too, and try it there

Since 1.5.2, `ccgh init` says that a path is too long when that is why an adoption fails. Only
Windows had tests that make a real path of that length; for Linux and macOS a test was fed the words
those systems use. Tried on a real Debian, `init` did refuse every path that was too long and left
nothing behind, but for the last twenty lengths before git itself gives up, a clone's path of 4039 to
4058 characters, it showed git's error without saying why. On Linux git cuts its message at 4096
bytes, so a path that fills it pushes the reason out.

What changed:

- `init` also measures the longest path the adoption needs against what the system takes, 4096 bytes
  on Linux and 1024 on macOS. Windows is not measured there: `core.longpaths` raises its limit, and
  what git says is enough.
- The tests make real paths of that length on Linux and macOS: one that just fits and is adopted,
  three that do not fit, and one that fits but fails for another reason, which must keep its own
  words. They run in CI, in `validate` for Linux and in `verify` for macOS; Windows skips them, as the
  others skip the Windows ones.

Every length from 3940 to 4059 was tried on Debian with git 2.47.3, before and after. After: up to
3966 the adoption is complete, from 3967 to 4058 it is refused with the reason and nothing is left,
and at 4059 git can no longer make the repository. That trial ran the code under Node; the tests in
CI run it under Bun.
