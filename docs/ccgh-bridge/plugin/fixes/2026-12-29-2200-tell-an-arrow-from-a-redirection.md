---
title: Tell an arrow from a redirection
date: 2026-12-29
issue: null
pr: null
---

# Tell an arrow from a redirection

A Claude hook refuses the shell commands that write into the content directory, so that only `Write` and `Edit` do, which the
other hooks can check. It took any `>` before a path of that directory for a redirection, the one of an arrow function
included: `bun -e 'const at = (n) => "docs/ccgh-bridge/a.md"'` was refused, though it writes nothing.

An arrow cannot simply be let through, because outside quotes a shell reads `echo a=>file` as a write to the file. The hook
now reads the command as the shell splits it, which the commit hooks already did, and lets `=>` through only when no
redirection into the content directory is found, neither in the command nor in the text it hands to a shell, such as
`bash -c`, `eval` or a heredoc. Any other `>` before such a path is judged as before, inside quotes too.

Two forms were refused and no longer are: an arrow stuck to a word, after a quote escaped as `$'\''` in Bash or as a
backquote and a quote in PowerShell. The reading of the command takes what follows for quoted text. A command sent through
`ssh` goes through as well, and writes on another machine. This hook guards against mistakes; CI judges the content itself.
