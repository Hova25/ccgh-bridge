---
title: Ignore capitals where only text is known
order: 2
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Ignore capitals where only text is known

Two rules have only a text to judge, with no disk to ask: a shell command, and the name of a file that
does not exist yet. On Windows and macOS, `echo x > Docs/ccgh-bridge/a.md` writes into the content
directory, and a new `claude.md` is read as `CLAUDE.md`; neither was noticed. Both rules now ignore
capitals, on every system. Where a disk tells capitals apart, the price is a refused command or a
question about a directory that only looks like the one meant.

**Files**

- Modify: `hooks/rules/refuse-bash-writes-to-content.ts`
- Modify: `hooks/rules/require-decision-notice.ts`
- Test: `hooks/rules/refuse-bash-writes-to-content.test.ts`
- Test: `hooks/rules/require-decision-notice.test.ts`

**Interfaces**

- Consumes: nothing from task 1. The two can be accepted or refused on their own.
- Produces: nothing new. Both rules keep `decide({ input, context })`.

- [ ] **Write the failing test**

In `hooks/rules/refuse-bash-writes-to-content.test.ts`, before `refuses tee`:

```ts
  it("refuses the content directory written with other capitals", () => {
    const other = "Docs/CCGH-Bridge";

    expect(run(`echo x > ${other}/harness/index.md`)).toMatch(/redirection/);
    expect(run(`echo x | tee ${other}/harness/index.md`)).toMatch(/tee/);
    expect(run(`sed -i s/a/b/ ${other}/harness/index.md`)).toMatch(/in-place/);
    expect(run(`cp a.md ${other}/harness/a.md`)).toMatch(/cp or mv/);
  });
```

In `hooks/rules/require-decision-notice.test.ts`, before `stays silent on a hooks directory that is
not the plugin's`:

```ts
  it.each(["claude.md", "Hooks/run.ts", ".Claude/settings.json"])(
    "asks before %s, which other capitals name on some disks",
    (file) => {
      expect(decide({ context: fake({}), input: edit({ file, newString: "x" }) })).toMatch(
        /harness/,
      );
    },
  );
```

- [ ] **Run it to verify it fails**

```bash
bun test hooks/rules
```

Expected: FAIL, 4 tests: one on the shell commands, three on the harness files.

- [ ] **Write the implementation**

In `hooks/rules/refuse-bash-writes-to-content.ts`, the target and the first four patterns become:

```ts
  // Windows and macOS take other capitals for the same directory, and a command is only text: no
  // disk is asked. Where a disk tells the two apart, this refuses a write to a directory named
  // like the content but for its capitals.
  const target = `[^\\s"'|;&>]*${escaped(`${context.content()}/`)}`;
  const writes = [
    { name: "a redirection", pattern: new RegExp(`>>?\\s*["']?${target}`, "i") },
    { name: "tee", pattern: new RegExp(`\\btee\\s+(?:-a\\s+)?["']?${target}`, "i") },
    {
      name: "an in-place edit",
      pattern: new RegExp(`\\b(?:sed|perl)\\b[^|;&]*-i[^|;&]*${target}`, "i"),
    },
    { name: "cp or mv", pattern: new RegExp(`\\b(?:cp|mv)\\s[^|;&]*${target}`, "i") },
```

The pattern for the PowerShell cmdlets already ignores capitals and stays as it is.

In `hooks/rules/require-decision-notice.ts`, the harness condition becomes:

```ts
  // A file not there yet has only the name it was given, and Windows and macOS read claude.md as
  // CLAUDE.md.
  const named = file.toLowerCase();

  if (harness.some((prefix) => named.startsWith(prefix)) || named.endsWith("claude.md")) {
    return "This changes the harness itself. Confirm the decision before it happens.";
  }
```

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks/rules
bun run verify
```

Expected: PASS, with no test changed or removed.

- [ ] **Commit**

```bash
git add hooks/rules
git commit -m "Ignore capitals where a rule has only text to judge"
```
