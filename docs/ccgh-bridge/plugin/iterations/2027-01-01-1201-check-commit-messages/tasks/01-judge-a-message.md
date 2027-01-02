---
title: Judge a message
order: 1
issue: 422
github:
  state: closed
  pr: 429
  merged_at: 2027-01-01T17:01:05Z
  synced_at: 2027-01-01T22:11:27.974Z
---

# Judge a message

Write the one function that says what is wrong with a commit message: its title, its description and its
`Record:` line. Claude's hook, CI and this repository's git hook will all call it, so it reads neither git nor
the disk: the caller says which files the commit changes and which files exist. Nothing calls it yet, so this
task changes nothing for anyone.

**Files**

- Create: `src/commit-message.ts`
- Test: `src/commit-message.test.ts`

**Interfaces**

- Consumes: `SLUG` and `DATED_NAME` from `src/model/schemas.ts`, which do not change.
- Produces, from `src/commit-message.ts`:
  - `faultsOf({ message, content, changed, exists }: Given): string[]`, every fault in the words shown to
    whoever wrote the message, and none when it follows the format. `content` is the content directory relative
    to the repository root, `changed` the files the commit changes or `null` when the caller cannot tell, and
    `exists` answers for a path relative to the root, directories included.
  - `withTrailers({ message, trailers }: { message: string; trailers: string[] }): string`, the message as
    `git commit --trailer` completes it.
  - `commitFormat: string`, the format as a refusal shows it, and `commitTypes: string[]`.

- [ ] **Write the failing test**

`src/commit-message.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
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
    exists: (file) => files.has(file),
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
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./src/commit-message.test.ts
```

It fails on `Cannot find module './commit-message'`.

- [ ] **Write the implementation**

`src/commit-message.ts`:

```ts
import { DATED_NAME, SLUG } from "./model/schemas";

export const commitTypes = [
  "build",
  "chore",
  "ci",
  "docs",
  "feat",
  "fix",
  "perf",
  "refactor",
  "revert",
  "style",
  "test",
];
export const titleLimit = 72;

export type Given = {
  message: string;
  // The content directory, relative to the repository root, as are the files below.
  content: string;
  // The files the commit changes, or null when the caller cannot tell.
  changed: string[] | null;
  exists: (file: string) => boolean;
};

const shape = /^([A-Za-z]+)(?:\(([^()]*)\))?!?: (.*)$/;
const domainName = new RegExp(`^${SLUG}$`);
const reference = new RegExp(`^(${DATED_NAME})(?:/(\\d+-${SLUG}))?$`);
const promotion = new RegExp(`^docs\\((${SLUG})\\): (?:validate|launch) (${DATED_NAME})$`);
// What `git revert` writes by itself, and what it writes when a revert is reverted.
const reverted = /^(?:Revert|Reapply) ".*"\n\n(?:.*\n)*?This reverts commit [0-9a-f]{40,64}\b/;
const trailer = /^(?:[A-Za-z0-9-]+\s*:(?!\/\/)|\(cherry picked from commit )/;
const recordLine = /^record\s*:\s*(.*)$/i;

const tidy = (message: string): string => message.replaceAll("\r\n", "\n").trim();

// git reads trailers in the last paragraph, and never in the title's.
const partsOf = (message: string) => {
  const [first = "", ...rest] = tidy(message).split(/\n(?:[ \t]*\n)+/);
  const last = (rest.at(-1) ?? "").split("\n");
  const closed =
    trailer.test(last[0] ?? "") && last.every((line) => trailer.test(line) || /^\s/.test(line));

  return {
    title: first.split("\n")[0] ?? "",
    runsOn: first.includes("\n"),
    description: closed ? rest.slice(0, -1) : rest,
    trailers: closed ? last : [],
  };
};

// As git adds the value of `--trailer`, which may separate the name with an equals sign.
export const withTrailers = ({
  message,
  trailers,
}: {
  message: string;
  trailers: string[];
}): string => {
  if (trailers.length === 0) return message;

  const lines = trailers.map((value) => value.replace(/^([A-Za-z0-9-]+)\s*[=:]\s*/, "$1: "));
  const gap = partsOf(message).trailers.length > 0 ? "\n" : "\n\n";

  return `${tidy(message)}${gap}${lines.join("\n")}`;
};

const titleFaults = ({ title, runsOn }: { title: string; runsOn: boolean }): string[] => {
  const read = shape.exec(title);
  const faults: string[] = [];
  const length = [...title].length;

  if (read) {
    const [, type = "", , subject = ""] = read;

    if (!commitTypes.includes(type)) {
      faults.push(`\`${type}\` is not a type; use one of ${commitTypes.join(", ")}.`);
    }
    if (subject.trim() === "") faults.push("The title says nothing after the colon.");
    if (/^\p{Lu}/u.test(subject)) faults.push("The title takes no capital after the colon.");
    if (subject.endsWith(".")) faults.push("The title ends with a period; remove it.");
  } else {
    faults.push(`The title is not \`<type>(<domain>): <subject>\`: ${JSON.stringify(title)}.`);
  }

  if (length > titleLimit) {
    faults.push(`The title holds ${length} characters; ${titleLimit} is the most.`);
  }
  if (runsOn) faults.push("The line after the title is not blank, so git reads it as the title.");

  return faults;
};

const domainFaults = ({
  domain,
  content,
  exists,
}: Pick<Given, "content" | "exists"> & { domain: string | undefined }): string[] => {
  if (!domain) return ["The title names no domain between parentheses."];
  if (domainName.test(domain) && exists(`${content}/${domain}`)) return [];

  return [`\`${domain}\` is not a domain: there is no ${content}/${domain}.`];
};

const recordFile = ({ value, folder }: { value: string; folder: string }): string[] => {
  const [, dated, task] = reference.exec(value) ?? [];

  if (!dated) return [];
  if (task) return [`${folder}/iterations/${dated}/tasks/${task}.md`];

  return [`${folder}/fixes/${dated}.md`, `${folder}/iterations/${dated}/spec.md`];
};

const recordFaults = ({
  message,
  trailers,
  folder,
  exists,
}: {
  message: string;
  trailers: string[];
  // Null when the title names no domain to look under.
  folder: string | null;
  exists: Given["exists"];
}): string[] => {
  const values = trailers.flatMap((line) => recordLine.exec(line)?.[1]?.trim() ?? []);

  if (values.length === 0) {
    return message.split("\n").some((line) => recordLine.test(line))
      ? [
          "git does not read the `Record:` line: put it in the last paragraph, with the other trailers such as `Co-Authored-By:` and no blank line between them.",
        ]
      : ["No `Record:` line names the fix, the iteration or the task this commit belongs to."];
  }

  if (!folder) return [];

  return values
    .filter((value) => !recordFile({ value, folder }).some(exists))
    .map((value) => `\`Record: ${value}\` names no fix, iteration or task of ${folder}.`);
};

// A decision or the page of a domain belongs to no record.
const belongsToNone = ({ content, changed }: Pick<Given, "content" | "changed">): boolean =>
  changed !== null &&
  changed.length > 0 &&
  changed.every((file) => {
    const [, folder] = file.startsWith(`${content}/`)
      ? file.slice(content.length + 1).split("/")
      : ["", "fixes"];

    return folder !== "fixes" && folder !== "iterations";
  });

// Every fault, in the words shown to whoever wrote the message; none when it follows the format.
export const faultsOf = ({ message, content, changed, exists }: Given): string[] => {
  const { title, runsOn, description, trailers } = partsOf(message);
  const [, promoted, iteration] = promotion.exec(title) ?? [];

  if (promoted && exists(`${content}/${promoted}/iterations/${iteration}/spec.md`)) return [];
  if (reverted.test(tidy(message))) return [];

  const domain = shape.exec(title)?.[2];
  const unknown = shape.test(title) ? domainFaults({ domain, content, exists }) : [];
  const folder = domain && unknown.length === 0 ? `${content}/${domain}` : null;

  return [
    ...titleFaults({ title, runsOn }),
    ...unknown,
    ...(description.length === 0 ? ["No description says why the change was made."] : []),
    ...(belongsToNone({ content, changed })
      ? []
      : recordFaults({ message, trailers, folder, exists })),
  ];
};

export const commitFormat = [
  "<type>(<domain>): <subject, in the imperative>",
  "",
  "<Why the change was made.>",
  "",
  "Record: <fix>, <iteration> or <iteration>/<task>",
].join("\n");
```

- [ ] **Run the tests to verify they pass**

The command of the second step passes, with 53 tests, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/commit-message.ts src/commit-message.test.ts
```

```bash
git commit -F - <<'EOF'
feat(plugin): judge a commit message

One function says what is wrong with a message, so that Claude's hook, CI and the
git hook of this repository cannot disagree.

Record: 2027-01-01-1201-check-commit-messages/01-judge-a-message
EOF
```
