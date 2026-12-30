---
title: Keep the front matter when formatting
date: 2026-12-30
issue: null
pr: null
---

# Keep the front matter when formatting

In a repository that uses Biome 2.6 with its default settings, ccgh damages the files it formats. Biome formats Markdown
since that version, and reads a front matter as prose unless its configuration says otherwise. A key that follows a list
then moves into the list:

```yaml
participants:

- claude
  title: Probe
```

The file can no longer be read, or says something else, and nothing announces it when it is written. The formatting hook
does this on each file the model writes into the content directory; `ccgh init`, `ccgh promote` and `ccgh scaffold` format
their files through the same code. `ccgh validate` reports a file that can no longer be read.

ccgh now reads the front matter again after each formatter, and compares it with the one it gave. When it no longer says
the same thing, the file stays as it was written, and the message names the formatter and what to do. For Biome, it is
the setting to add to `biome.json`:

```json
{ "markdown": { "parser": { "frontmatter": true } } }
```

The check knows nothing of Biome: it holds for any formatter, and for a front matter that disappears. One that is only
written differently, with other quotes or another indentation, is still accepted. One that could not be read before has
nothing to be compared with, so the formatter is followed, as before.

Without the setting, the repository's own `biome check` refuses the files ccgh leaves as written, and `biome check --write`
damages them: ccgh cannot prevent what it does not run. A file that was already damaged is not repaired.

The defect came to light with the update to Biome 2.6.12, which this repository has not taken yet. The tests hold the
answer of that version, and one of them runs the Biome that is installed: it fails without this repair once 2.6.12 is
there, which was checked in a copy. 2.5.15 leaves Markdown alone, and 2.6.2 is the first version seen to do the damage.
A real session of Claude Code wrote the same file with both versions of the plugin, in a repository made for it: ccgh
1.9.2 damaged it, and the repaired copy kept it and gave the setting. With the setting, the hook formats the file and
`biome check` accepts it.
