---
title: Judge where a command writes
date: 2027-01-01
issue: null
pr: null
---

# Judge where a command writes

A Claude hook refuses the shell commands that write into the content directory, so that only `Write` and `Edit` do, which the
other hooks can check. It looked for a few spellings in the text of the command, and was wrong both ways. It let through
`sed -Ei 's/a/b/' docs/ccgh-bridge/notes.md`, the same with `-i` at the end, `perl -pi -e`, and any `sed -i` whose script holds
a `;`: the document was changed. It refused `cp docs/ccgh-bridge/notes.md /tmp/copy.md`, and a `sed -i` on another file whose
script names a document, which only read or quote it.

The hook now reads the words of each command and judges the files it writes:

- `sed`, `perl`, `ruby` and `awk` when they edit in place, wherever the option stands; `tee`; the `of=` of `dd`; the last
  argument of `cp`, or its `-t`; both ends of `mv`, since taking a document away changes the content;
- the PowerShell cmdlets and their aliases, by parameter or by position. `Copy-Item` out of the content is allowed,
  `Move-Item` is not;
- the content directory itself, without a slash after it, as well as what it holds.

It looks inside what a shell, `find -exec`, `xargs` or another program is given to run. Text that nothing runs is allowed: what
`echo`, `grep`, `gh` or a commit message quotes, a comment, a script being written to a file.

When only the running command knows the file, as in `sed -i … "$f"`, `find … -exec sed -i … {} +` or `… | xargs sed -i …`, it is
refused if the command names the content directory anywhere. This refuses some harmless commands, such as
`cp docs/ccgh-bridge/notes.md "$TMPDIR/copy.md"`: give the path in full, or split the command in two.

Redirections are judged as before, inside quotes too. Still unseen: a path relative to a directory the command enters
(`cd docs/ccgh-bridge && sed -i … notes.md`), a pattern that reaches the content without naming it (`docs/*/notes.md`), a script
that writes, and programs not listed here, such as `rsync` or `install`. This hook guards against mistakes; CI judges the
content itself.

75 commands were run in a throwaway directory, in Bash and Windows PowerShell, and what changed on the disk was compared with
the answer: none was judged wrong, where the former rule was wrong on 50. `ruby` was not installed there, and macOS's own `sed`
was not tried: only tests cover those two. Of 2,870 combined commands put to both rules, the only refusals lost are of text
that is quoted and never run.
