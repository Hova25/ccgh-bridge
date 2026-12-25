---
title: Ignore capitals where only text is known
order: 2
issue: 277
github:
  state: closed
  pr: 279
  merged_at: 2026-12-24T17:29:51Z
  synced_at: 2026-12-25T12:03:35.723Z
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

  it("refuses other capitals in a name with accents", () => {
    const decision = decide({
      input: { tool_input: { command: "echo x > études/a.md" } },
      context: fake({ content: () => "Études" }),
    });

    expect(decision).toMatch(/redirection/);
  });

  it("allows perl reading a content file with a library directory, which is -I and not -i", () => {
    expect(run(`perl -Ilib report.pl ${content}/harness/index.md`)).toBeNull();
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

Expected: FAIL, 5 tests: two on the shell commands, three on the harness files. The one on `perl -I`
passes already, and is there to stay so: ignoring capitals in the whole command would refuse it.

- [ ] **Write the implementation**

In `hooks/rules/refuse-bash-writes-to-content.ts`, below `escaped`:

```ts
// Windows and macOS take other capitals for the same directory, and a command is only text: no disk
// is asked. Where a disk tells the two apart, this refuses a write to a directory named like the
// content but for its capitals. The rest of the command keeps its own: perl -I reads, perl -i writes.
const inAnyCapitals = (pattern: string): string =>
  pattern.replace(
    /\p{L}/gu,
    (letter) => `(?:${letter}|${letter.toLowerCase()}|${letter.toUpperCase()})`,
  );
```

The target becomes:

```ts
  const target = `[^\\s"'|;&>]*${inAnyCapitals(escaped(`${context.content()}/`))}`;
```

The patterns stay as they are.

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
