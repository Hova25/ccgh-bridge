---
title: Format a file of blank lines
date: 2026-12-19
issue: null
pr: null
---

# Format a file of blank lines

ccgh runs Prettier with `--ignore-unknown`, which answers nothing at all for a file type it does
not know, so ccgh took an empty answer to a non-empty file for that case and left the file as
written. Prettier gives the same empty answer when it formats a file it does know that holds only
blank lines, such as a Markdown file of newlines. That file was left as written too, and the
host's `prettier --check` then refused a file the formatting hook had said nothing about. The
independent review of the neutral formatting iteration found it.

When Prettier answers nothing to a text made only of whitespace, ccgh now asks
`prettier --file-info` whether it infers a parser for that path: if it does, the empty answer is
the formatted file; if not, the type is unknown and the file is left alone, as before. The extra
call happens only in that case, so nothing else pays for it.
