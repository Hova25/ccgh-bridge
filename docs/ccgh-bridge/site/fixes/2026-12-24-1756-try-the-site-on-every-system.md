---
title: Try the site on every system
date: 2026-12-24
issue: null
pr: null
---

# Try the site on every system

The documentation site was only ever built on Linux, by the workflow that publishes it. No test built
it, and none served it, so `ccgh docs` could have stopped working on macOS or Windows without anything
saying so. Building it relies on native programs that differ on each system, and writes paths that
Windows spells its own way.

A test now runs the real `ccgh docs --build` on a small repository whose path has spaces and accents,
and reads the result: the links carry the path the site is published under, none holds a Windows
separator, and a fix links to its issue. A second one starts `ccgh docs`, reads a page and stops the
server. The suite runs on Linux, macOS and Windows for every pull request, so both do.

The second test runs in CI only. Astro keeps one server for each copy of the plugin, and `ccgh docs`
answers with the one already running: on a developer's machine, before a push, stopping it could stop
the site they are reading. It listens on this computer only: a port opened on every network makes
Windows ask whoever runs the suite to let Bun through the firewall.

Nothing was found broken on Windows, and `ccgh docs` itself does not change.
