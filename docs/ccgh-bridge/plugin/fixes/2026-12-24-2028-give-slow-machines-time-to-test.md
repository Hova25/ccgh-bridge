---
title: Give slow machines time to test
date: 2026-12-24
issue: null
pr: null
---

# Give slow machines time to test

The first run of the checks on an Intel Mac, on 2026-12-24, failed on four tests of 935. Bun stopped
each of them after five seconds, its default limit, before it had finished. The machine is slow: the
tests took 250 seconds there, against 75 on the Apple Mac and 132 on Windows. The four start real git
processes, Husky or Prettier. A check that fails because of the machine says nothing about ccgh, and
would be red every Monday.

Each test now has 30 seconds. What the tests check does not change, and one that hangs is still
stopped. The tests that set a longer limit of their own keep it.

The limit is an option of the `test` script, and `verify` now goes through that script, so that it is
written once. Two other places were tried and do not work: Bun ignores a `timeout` in `bunfig.toml`
without a word, and a limit set in the preload applies to the first test file only. `bun test` typed
by hand therefore keeps Bun's five seconds; `bun run test` has the 30.

Whether the four tests pass on an Intel Mac once they can finish is not known before this runs there.
