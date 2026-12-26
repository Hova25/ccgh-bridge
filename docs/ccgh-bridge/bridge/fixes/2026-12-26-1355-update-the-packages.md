---
title: Update astro, zod and the types of Bun
date: 2026-12-26
issue: null
pr: null
---

# Update astro, zod and the types of Bun

Dependabot proposed new versions of four packages in #309. This takes three of them: `astro` from
7.3.3 to 7.5.3, `zod` from 4.6.5 to 4.6.7 and `@types/bun` from 1.4.2 to 1.5.0. None is a major
version. Built from the same content, the 174 pages of the site are the same, byte for byte, with the
old packages and with the new ones.

`@biomejs/biome` stays at 2.5.14. On a Windows machine where Smart App Control is on, version 2.6.12,
released four days earlier, does not start: its program is not signed, and Windows refuses the unsigned
programs it does not know. `bun run lint` would fail there, and the git hooks with it, so nobody could
commit from such a machine. It can be tried again once Windows lets it start.

Two things then await whoever updates it. Biome 2.6.12 also checks the Markdown files, and `bun run
lint` reported 190 errors in #309: `biome.json` can leave them out. It also warns about the order of
the selectors in `site/src/styles/base.css`.
