import { describe, expect, it } from "bun:test";
import { posix } from "node:path";
import { spawnSync } from "../tests/processes";
import { commitFormat, commitTypes, faultsOf, withTrailers } from "./commit-message";

const fix = "2027-01-01-1040-judge-where-a-command-writes";
const iteration = "2027-01-01-1201-check-commit-messages";
const files = new Set([
  "docs/notes/plugin",
  `docs/notes/plugin/fixes/${fix}.md`,
  `docs/notes/plugin/iterations/${iteration}/spec.md`,
  `docs/notes/plugin/iterations/${iteration}/tasks/02-read-the-message.md`,
]);

const message = ({
  title = "fix(plugin): judge where a command writes",
  description = "The guard refused harmless copies.",
  trailers = [`Record: ${fix}`],
}: {
  title?: string;
  description?: string;
  trailers?: string[];
} = {}): string => [title, description, trailers.join("\n")].filter(Boolean).join("\n\n");

const judged = (text: string, changed: string[] | null = null): string[] =>
  faultsOf({
    message: text,
    content: "docs/notes",
    changed,
    exists: (file) => files.has(posix.normalize(file)),
  });

describe("a message that follows the format", () => {
  it.each(commitTypes)("may have the type %s", (type) => {
    expect(judged(message({ title: `${type}(plugin): judge a command` }))).toEqual([]);
  });

  it.each([
    ["a breaking change", "feat(plugin)!: refuse an unnamed commit"],
    ["a subject that starts with a backquote", "fix(plugin): `-R` keeps the worktree"],
    ["a subject that starts with a digit", "docs(plugin): 3 pages say it"],
    ["72 characters", `fix(plugin): ${"a".repeat(72 - "fix(plugin): ".length)}`],
  ])("may have %s", (_, title) => {
    expect(judged(message({ title }))).toEqual([]);
  });

  it.each([
    ["a fix", fix],
    ["an iteration", iteration],
    ["a task", `${iteration}/02-read-the-message`],
  ])("may name %s", (_, record) => {
    expect(judged(message({ trailers: [`Record: ${record}`] }))).toEqual([]);
  });

  it("may have other trailers, before or after, and Windows line endings", () => {
    const author = "Co-Authored-By: Claude <noreply@anthropic.com>";

    for (const trailers of [
      [`Record: ${fix}`, author],
      [author, `Record: ${fix}`],
    ]) {
      expect(judged(message({ trailers }))).toEqual([]);
      expect(judged(message({ trailers }).replaceAll("\n", "\r\n"))).toEqual([]);
    }
  });

  it("may have a description of any length, in several paragraphs", () => {
    expect(judged(message({ description: `${"long ".repeat(60)}\n\nNote: more.` }))).toEqual([]);
  });
});

describe("a title", () => {
  it.each([
    ["no type", "Judge where a command writes", "is not `<type>(<domain>): <subject>`"],
    ["an unknown type", "repair(plugin): judge a command", "`repair` is not a type"],
    ["a capital type", "Fix(plugin): judge a command", "`Fix` is not a type"],
    ["no domain", "fix: judge a command", "names no domain"],
    ["an unknown domain", "fix(billing): judge a command", "there is no docs/notes/billing"],
    ["a domain that climbs", "fix(../notes/plugin): judge a command", "is not a domain"],
    ["a capital", "fix(plugin): Judge a command", "no capital"],
    ["an accented capital", "fix(plugin): Élan", "no capital"],
    ["a final period", "fix(plugin): judge a command.", "ends with a period"],
    ["no subject", "fix(plugin): ", "says nothing after the colon"],
    ["73 characters", `fix(plugin): ${"a".repeat(73 - 13)}`, "holds 73 characters"],
  ])("is refused with %s", (_, title, fault) => {
    expect(judged(message({ title })).join("\n")).toContain(fault);
  });

  it("is refused when the next line is not blank, since git reads both as the title", () => {
    expect(judged(message().replace("\n\n", "\n")).join("\n")).toContain("is not blank");
  });
});

describe("a description", () => {
  it("is asked for", () => {
    expect(judged(message({ description: "" }))).toEqual([
      "No description says why the change was made.",
    ]);
  });
});

describe("a record", () => {
  it("is asked for", () => {
    expect(judged(message({ trailers: [] }))).toEqual([
      "No `Record:` line names the fix, the iteration or the task this commit belongs to.",
    ]);
  });

  it.each([
    "2027-01-01-1040-another",
    `${iteration}/03-not-written`,
    `plugin/${fix}`,
    "the guard",
    "",
  ])("is refused when it names nothing: %s", (record) => {
    expect(judged(message({ trailers: [`Record: ${record}`] })).join("\n")).toMatch(
      /names no fix, iteration or task of docs\/notes\/plugin/,
    );
  });

  // A line this rule takes and git does not would be lost to `git log`.
  it.each([
    [`why\n\nRecord: ${fix}`, true],
    [`why\n\nRecord:${fix}\nA-B: c`, true],
    [`why\n\nRecord: ${fix}\n\nA-B: c`, false],
    [`why\nRecord: ${fix}`, false],
    [`why\n\nsee:\nhttps://example.invalid\nRecord ${fix}`, false],
  ])("is read where git reads it: %j", (body, found) => {
    const text = `fix(plugin): judge a command\n\n${body}\n`;
    const { stdout } = spawnSync(["git", "interpret-trailers", "--parse"], {
      stdin: new TextEncoder().encode(text),
    });

    expect(stdout.toString().includes(`Record: ${fix}`)).toBe(found);
    expect(judged(text).length === 0).toBe(found);
  });

  it("is refused apart from the other trailers, saying where to put it", () => {
    const text = message({ trailers: [`Record: ${fix}\n\nCo-Authored-By: a <a@example.invalid>`] });

    expect(judged(text).join("\n")).toContain("no blank line between them");
  });

  it("is not looked for under a domain that does not exist", () => {
    expect(judged(message({ title: "fix(billing): judge a command" }))).toHaveLength(1);
  });

  it("is not asked of a commit of content that belongs to none", () => {
    const text = message({ title: "docs(plugin): decide", trailers: [] });
    const decision = "docs/notes/plugin/decisions/001-x.md";

    expect(judged(text, [decision, "docs/notes/plugin/index.md"])).toEqual([]);

    for (const other of [
      `docs/notes/plugin/fixes/${fix}.md`,
      `docs/notes/plugin/iterations/${iteration}/spec.md`,
      "src/a.ts",
      "docs/other.md",
    ]) {
      expect(judged(text, [decision, other]), other).toHaveLength(1);
    }

    expect(judged(text, [])).toHaveLength(1);
    expect(judged(text, null)).toHaveLength(1);
  });
});

describe("what is asked nothing more", () => {
  it.each(["validate", "launch"])("is the promotion ccgh commits: %s", (step) => {
    expect(judged(`docs(plugin): ${step} ${iteration}`)).toEqual([]);
    expect(judged(`docs(plugin): ${step} 2027-01-01-0000-unknown`)).not.toEqual([]);
    expect(judged(`docs(plugin): ${step} ${iteration} again`)).not.toEqual([]);
  });

  it("is a revert as git writes it, and its own revert", () => {
    const commit = "0123456789abcdef0123456789abcdef01234567";

    expect(judged(`Revert "Anything"\n\nThis reverts commit ${commit}.`)).toEqual([]);
    expect(judged(`Reapply "Anything"\n\nThis reverts commit ${commit}.`)).toEqual([]);
    expect(judged('Revert "Anything"')).not.toEqual([]);
  });
});

describe("the faults", () => {
  it("are all given at once", () => {
    expect(judged("Fix things.")).toHaveLength(3);
  });

  it("are none in the format that is shown, once filled in", () => {
    const filled = commitFormat
      .replace("<type>(<domain>): <subject, in the imperative>", "fix(plugin): judge a command")
      .replace("<fix>, <iteration> or <iteration>/<task>", fix);

    expect(judged(filled)).toEqual([]);
  });
});

describe("trailers given apart from the message", () => {
  it("join the last paragraph when it holds some, and make one otherwise", () => {
    expect(withTrailers({ message: "a\n\nb\n", trailers: [`Record=${fix}`] })).toBe(
      `a\n\nb\n\nRecord: ${fix}`,
    );
    expect(withTrailers({ message: "a\n\nb\n\nC: d", trailers: [`Record: ${fix}`, "E:f"] })).toBe(
      `a\n\nb\n\nC: d\nRecord: ${fix}\nE: f`,
    );
    expect(withTrailers({ message: "a\n", trailers: [] })).toBe("a\n");
  });
});
