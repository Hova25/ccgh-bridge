---
title: Judge a call with every rule
order: 1
issue: 295
github:
  state: closed
  pr: 297
  merged_at: 2026-12-25T20:33:51Z
  synced_at: 2026-12-25T21:55:56.820Z
---

# Judge a call with every rule

Each command starts eight Bun processes, one for each rule, and each write starts three. One process now
asks every rule that watches the tool, gives all the reasons of the quick rules at once, and runs the
repository's `check` last, only when nothing else refuses. Every rule decides what it decided before.

**Files**

- Create: `hooks/judge.ts`
- Create: `hooks/answer.ts`
- Modify: `hooks/run.ts`
- Modify: `hooks/hooks.json`
- Test: `hooks/judge.test.ts`
- Test: `hooks/run.test.ts`
- Test: `hooks/written-file.test.ts`
- Test: `tests/plugin.test.ts`

**Interfaces**

- Consumes: `Context`, `Decide` and `HookInput` from `hooks/context.ts`; `shell({ directory })` and
  `project()` from `hooks/shell.ts`; `namesOf({ file, cwd })` from `hooks/written-file.ts`;
  `commitCommand`, `commitDirectory` and `missingDirectory` from `hooks/commit.ts`; the `decide` of each
  file in `hooks/rules/`. None of them changes.
- Produces, for task 2: `hooks/run.ts`, which takes no argument, and the single `PreToolUse` entry of
  `hooks/hooks.json`.
- Produces: `rulesOf: Map<string, Rule[]>`, `judge({ rules, places }): Verdict`,
  `remembered(context): Context` and `answer(text): Verdict`.

- [ ] **Write the failing test**

Create `hooks/judge.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import type { Context, HookInput } from "./context";
import { fake } from "./fake-context";
import { judge, type Rule, remembered, rulesOf } from "./judge";

const input: HookInput = { tool_name: "Bash", tool_input: { command: "ls" } };
const nowhere = [{ input, context: fake({}) }];

const refuses = (name: string): Rule => ({ name, decide: () => `${name} says no` });
const allows: Rule = { name: "allows", decide: () => null };
const asks: Rule = { name: "asks", decide: () => "is it decided?", asks: true };
const breaks: Rule = {
  name: "breaks",
  decide: () => {
    throw new Error("git is gone");
  },
};

const slow = (answer: string | null): Rule & { times: () => number } => {
  let times = 0;

  return {
    name: "slow",
    slow: true,
    decide: () => {
      times += 1;

      return answer;
    },
    times: () => times,
  };
};

describe("judging one call with several rules", () => {
  it("allows what no rule speaks about", () => {
    expect(judge({ rules: [allows], places: nowhere })).toEqual({ kind: "allow" });
  });

  it("gives every reason of the quick rules at once", () => {
    expect(judge({ rules: [refuses("a"), allows, refuses("b")], places: nowhere })).toEqual({
      kind: "refuse",
      reason: "a says no\n\nb says no",
    });
  });

  it("refuses when a rule breaks, naming it, and still asks the others", () => {
    expect(judge({ rules: [breaks, refuses("b")], places: nowhere })).toEqual({
      kind: "refuse",
      reason: "b says no\n\nhook failed in breaks: git is gone",
    });
  });

  it("says once what breaks several rules, naming them all", () => {
    expect(judge({ rules: [breaks, { ...breaks, name: "too" }], places: nowhere })).toEqual({
      kind: "refuse",
      reason: "hook failed in breaks, too: git is gone",
    });
  });

  it("leaves a slow rule out once a quick one breaks", () => {
    const check = slow(null);

    expect(judge({ rules: [breaks, check], places: nowhere }).kind).toBe("refuse");
    expect(check.times()).toBe(0);
  });

  it("asks when nothing refuses", () => {
    expect(judge({ rules: [asks, allows], places: nowhere })).toEqual({
      kind: "ask",
      reason: "is it decided?",
    });
  });

  it("refuses rather than asks, and gives the refusal alone", () => {
    expect(judge({ rules: [asks, refuses("b")], places: nowhere })).toEqual({
      kind: "refuse",
      reason: "b says no",
    });
  });

  it("leaves a slow rule out once another refuses, wherever it stands", () => {
    const check = slow("the checks fail");

    expect(judge({ rules: [check, refuses("a")], places: nowhere })).toEqual({
      kind: "refuse",
      reason: "a says no",
    });
    expect(check.times()).toBe(0);
  });

  it("asks a slow rule before it puts a question", () => {
    expect(judge({ rules: [asks, slow("the checks fail")], places: nowhere })).toEqual({
      kind: "refuse",
      reason: "the checks fail",
    });
    expect(judge({ rules: [asks, slow(null)], places: nowhere }).kind).toBe("ask");
  });

  it("asks about each name of a file, and stops at the first that is refused", () => {
    const seen: string[] = [];
    const rule: Rule = {
      name: "by name",
      decide: ({ input: { tool_input: tool } }) => {
        seen.push(tool?.file_path ?? "");

        return tool?.file_path === "b" ? "b is refused" : null;
      },
    };
    const places = ["a", "b", "c"].map((file) => ({
      input: { tool_name: "Write", tool_input: { file_path: file } },
      context: fake({}),
    }));

    expect(judge({ rules: [rule], places })).toEqual({ kind: "refuse", reason: "b is refused" });
    expect(seen).toEqual(["a", "b"]);
  });
});

describe("the table of rules", () => {
  const names = (tool: string) => (rulesOf.get(tool) ?? []).map(({ name }) => name);

  it("gives a command and a write the rules that watch them", () => {
    for (const tool of ["Bash", "PowerShell"]) {
      expect(names(tool).sort(), tool).toEqual([
        "check-staged-files",
        "enforce-iteration-isolation",
        "enforce-language",
        "protect-main-branch",
        "refuse-bash-writes-to-content",
        "refuse-hook-bypass",
        "require-a-home",
        "require-decision-notice",
      ]);
    }

    for (const tool of ["Write", "Edit"]) {
      expect(names(tool).sort(), tool).toEqual([
        "enforce-language",
        "protect-generated-frontmatter",
        "require-decision-notice",
      ]);
    }
  });

  it("lets one rule ask, and one wait", () => {
    const all = [...new Set([...rulesOf.values()].flat())];

    expect(all.filter(({ asks }) => asks).map(({ name }) => name)).toEqual([
      "require-decision-notice",
    ]);
    expect(all.filter(({ slow }) => slow).map(({ name }) => name)).toEqual(["check-staged-files"]);
  });

  // Rules that share a process must not lean on one another: together they say what each says alone.
  const world = (branch: string, staged: string[]): Context =>
    fake({
      currentBranch: () => branch,
      stagedFiles: () => staged,
      check: () => "",
      content: () => "docs/notes",
      repository: () => "/repo",
      fileExists: () => true,
      configuration: () => ({ language: { refuse: ["avec", "pour"] } }),
    });
  const record = "docs/notes/a/fixes/2026-01-01-0900-b.md";
  const two = ["01", "02"].map((day) => `docs/notes/a/iterations/2026-01-${day}-x/spec.md`);

  it.each([
    { tool: "Bash", call: { command: "ls -la" }, context: world("main", []) },
    { tool: "Bash", call: { command: 'git commit -m "x"' }, context: world("main", ["a.ts"]) },
    { tool: "Bash", call: { command: 'git commit -m "x"' }, context: world("fix/a/b", two) },
    { tool: "Bash", call: { command: 'git commit -m "x"' }, context: world("fix/a/b", [record]) },
    { tool: "Bash", call: { command: "git commit -nm avec-pour" }, context: world("x", ["a.ts"]) },
    { tool: "Bash", call: { command: "echo a > docs/notes/a.md" }, context: world("main", []) },
    { tool: "PowerShell", call: { command: "del a.test.ts" }, context: world("main", []) },
    { tool: "Write", call: { file_path: "src/a.ts", content: "x" }, context: world("main", []) },
    {
      tool: "Write",
      call: { file_path: "docs/notes/a.md", content: "issue: 3\navec pour" },
      context: world("main", []),
    },
    { tool: "Edit", call: { file_path: "CLAUDE.md", new_string: "x" }, context: world("main", []) },
  ])("says of $tool $call what each rule says alone", ({ tool, call, context }) => {
    const rules = rulesOf.get(tool) ?? [];
    const place = { input: { tool_name: tool, tool_input: call }, context };
    const alone = rules.flatMap((rule) => {
      const reason = rule.decide(place);

      return reason ? [{ kind: rule.asks ? "ask" : "refuse", reason }] : [];
    });
    const refused = alone.filter(({ kind }) => kind === "refuse");
    const expected = refused.length > 0 ? refused : alone;
    const verdict = judge({ rules, places: [{ ...place, context: remembered(context) }] });

    expect(verdict.kind).toBe((expected[0]?.kind ?? "allow") as typeof verdict.kind);
    expect("reason" in verdict ? verdict.reason : "").toBe(
      expected.map(({ reason }) => reason).join("\n\n"),
    );
  });
});

describe("a remembered context", () => {
  it("asks each question about the repository once", () => {
    const asked: string[] = [];
    const answer =
      <Value>({ name, value }: { name: string; value: Value }) =>
      (): Value => {
        asked.push(name);

        return value;
      };
    const context = remembered(
      fake({
        currentBranch: answer({ name: "branch", value: "main" }),
        stagedFiles: answer({ name: "staged", value: [] }),
        content: answer({ name: "content", value: "docs" }),
        repository: answer({ name: "repository", value: "/repo" }),
        configuration: answer({ name: "configuration", value: {} }),
      }),
    );

    for (let time = 0; time < 3; time += 1) {
      expect(context.currentBranch()).toBe("main");
      expect(context.stagedFiles()).toEqual([]);
      expect(context.content()).toBe("docs");
      expect(context.repository()).toBe("/repo");
      expect(context.configuration()).toEqual({});
    }

    expect(asked).toEqual(["branch", "staged", "content", "repository", "configuration"]);
  });
});
```

In `hooks/run.test.ts`, `invoke` no longer takes a rule, and every call names its tool:

```ts
const invoke = async (input: unknown) => {
  const child = spawn(["bun", entry], { stdin: "pipe", stderr: "pipe" });
```

Every `invoke({ rule, input: { … } })` becomes `invoke({ tool_name, … })`, with `"Write"` where the call
has a `file_path` and `"Bash"` where it has a `command`; the two tests that spawn the entry point
themselves drop the rule from the command in the same way, and the one about `CLAUDE.md` adds
`tool_name: "Write"`. Where three rules were asked in a loop about a missing directory, one call is
enough. The commit into the clone also has to be refused for the right reason:

```ts
    expect(intoClone.code).toBe(2);
    expect(intoClone.stderr).toContain("while main is checked out");
```

Two tests change what they ask. The unknown rule becomes an unknown tool:

```ts
  it("refuses rather than allows a tool it has no rule for", async () => {
    for (const input of [{}, { tool_name: "NotebookEdit", tool_input: {} }]) {
      const { code, stderr } = await invoke(input);

      expect(code).toBe(2);
      expect(stderr).toContain("no rule for the tool");
    }
  });
```

"Leaves a tool call that commits nothing alone" asked one rule about a session whose directory is gone.
Two other rules refuse such a call today, for want of a repository, so it now asks that the reason does
not speak of a commit:

```ts
  it("speaks of a commit's directory only when the call commits", async () => {
    const gone = join(tmpdir(), "ccgh-run-no-such-directory");

    for (const input of [
      { tool_name: "Bash", cwd: gone, tool_input: { command: "git status" } },
      {
        tool_name: "Write",
        cwd: gone,
        tool_input: { file_path: "a.md", content: "An ordinary sentence." },
      },
    ]) {
      expect((await invoke(input)).stderr).not.toContain("Refusing to judge a commit");
    }
  });
```

In `hooks/written-file.test.ts`, `answer` loses its `rule` in the same way, in its parameters, in the
command it spawns and in every call. It already sends `tool_name: "Write"`.

In `tests/plugin.test.ts`, import `rulesOf` from `../hooks/judge`, remove the helper `rules` and the loop
that used it in `names a command that resolves to a file`, and replace `registers every rule that exists`
and `refuses a skipped git hook from the shell tools` with:

```ts
  it("asks every rule that exists, because a rule nobody runs looks like a rule that passes", async () => {
    const written = (await readdir(join(root, "hooks/rules")))
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .map((name) => name.replace(/\.ts$/, ""))
      .sort();
    const all = [...new Set([...rulesOf.values()].flat())];

    expect(all.map(({ name }) => name).sort()).toEqual(written);

    // A name beside another rule's function would refuse under the wrong name.
    for (const { name, decide } of all) {
      expect((await import(join(root, "hooks/rules", `${name}.ts`))).decide, name).toBe(decide);
    }
  });

  it("starts one hook before a call, for exactly the tools that have rules", async () => {
    const parsed = JSON.parse(await readFile(join(root, "hooks/hooks.json"), "utf8"));
    const pluginRoot = ["$", "{CLAUDE_PLUGIN_ROOT}"].join("");

    expect(parsed.hooks.PreToolUse).toEqual([
      {
        matcher: [...rulesOf.keys()].join("|"),
        hooks: [{ type: "command", command: `bun "${pluginRoot}/hooks/run.ts"` }],
      },
    ]);
  });
```

That `refuse-hook-bypass` watches `Bash` and `PowerShell` alone is now asked by `hooks/judge.test.ts`.

- [ ] **Run it to verify it fails**

```bash
bun test hooks/judge.test.ts hooks/run.test.ts tests/plugin.test.ts
```

Expected: `Cannot find module './judge'`, and the entry point refusing with `unknown rule`.

- [ ] **Write the implementation**

Create `hooks/judge.ts`:

```ts
import { messageOf } from "../src/errors";
import type { Context, Decide, HookInput } from "./context";
import { decide as checkStagedFiles } from "./rules/check-staged-files";
import { decide as enforceIterationIsolation } from "./rules/enforce-iteration-isolation";
import { decide as enforceLanguage } from "./rules/enforce-language";
import { decide as protectGeneratedFrontmatter } from "./rules/protect-generated-frontmatter";
import { decide as protectMainBranch } from "./rules/protect-main-branch";
import { decide as refuseBashWritesToContent } from "./rules/refuse-bash-writes-to-content";
import { decide as refuseHookBypass } from "./rules/refuse-hook-bypass";
import { decide as requireAHome } from "./rules/require-a-home";
import { decide as requireDecisionNotice } from "./rules/require-decision-notice";

export type Rule = {
  name: string;
  decide: Decide;
  // The work is legitimate and the decision is the human's. Every other rule refuses outright.
  asks?: true;
  // It may take minutes, so it waits until nothing else refuses.
  slow?: true;
};

export type Place = { input: HookInput; context: Context };

export type Verdict =
  | { kind: "allow" }
  | { kind: "ask"; reason: string }
  | { kind: "refuse"; reason: string };

const language: Rule = { name: "enforce-language", decide: enforceLanguage };
const notice: Rule = { name: "require-decision-notice", decide: requireDecisionNotice, asks: true };

const command: Rule[] = [
  { name: "protect-main-branch", decide: protectMainBranch },
  { name: "enforce-iteration-isolation", decide: enforceIterationIsolation },
  { name: "require-a-home", decide: requireAHome },
  language,
  { name: "refuse-bash-writes-to-content", decide: refuseBashWritesToContent },
  { name: "refuse-hook-bypass", decide: refuseHookBypass },
  notice,
  { name: "check-staged-files", decide: checkStagedFiles, slow: true },
];

const write: Rule[] = [
  { name: "protect-generated-frontmatter", decide: protectGeneratedFrontmatter },
  language,
  notice,
];

export const rulesOf = new Map<string, Rule[]>([
  ["Bash", command],
  ["PowerShell", command],
  ["Write", write],
  ["Edit", write],
]);

const once = <Answer>(ask: () => Answer): (() => Answer) => {
  let known: { answer: Answer } | undefined;

  return () => {
    known ??= { answer: ask() };

    return known.answer;
  };
};

// Several rules ask git the same question, and each answer costs a process.
export const remembered = (context: Context): Context => ({
  ...context,
  currentBranch: once(context.currentBranch),
  stagedFiles: once(context.stagedFiles),
  content: once(context.content),
  repository: once(context.repository),
  configuration: once(context.configuration),
});

type Answer =
  | { kind: "ask" | "refuse"; reason: string }
  | { kind: "broken"; rule: string; error: string };

const answerOf = ({ rule, places }: { rule: Rule; places: Place[] }): Answer[] => {
  try {
    for (const place of places) {
      const reason = rule.decide(place);

      if (reason) return [{ kind: rule.asks ? "ask" : "refuse", reason }];
    }
  } catch (error) {
    // A hook that fails open is worse than no hook, because it is believed.
    return [{ kind: "broken", rule: rule.name, error: messageOf(error) }];
  }

  return [];
};

// One cause, such as a ccgh.json that cannot be read, breaks every rule in the same words.
const failures = (answers: Answer[]): string[] => {
  const rules = new Map<string, string[]>();

  for (const answer of answers) {
    if (answer.kind !== "broken") continue;

    rules.set(answer.error, [...(rules.get(answer.error) ?? []), answer.rule]);
  }

  return [...rules].map(([error, names]) => `hook failed in ${names.join(", ")}: ${error}`);
};

const reasons = ({ answers, kind }: { answers: Answer[]; kind: "ask" | "refuse" }): string[] =>
  answers.flatMap((answer) => (answer.kind === kind ? [answer.reason] : []));

export const judge = ({ rules, places }: { rules: Rule[]; places: Place[] }): Verdict => {
  const answers = rules.filter(({ slow }) => !slow).flatMap((rule) => answerOf({ rule, places }));

  for (const rule of rules.filter(({ slow }) => slow)) {
    if (answers.every(({ kind }) => kind === "ask")) answers.push(...answerOf({ rule, places }));
  }

  const refusals = [...reasons({ answers, kind: "refuse" }), ...failures(answers)];

  if (refusals.length > 0) return { kind: "refuse", reason: refusals.join("\n\n") };

  const questions = reasons({ answers, kind: "ask" });

  return questions.length > 0 ? { kind: "ask", reason: questions.join("\n\n") } : { kind: "allow" };
};
```

Create `hooks/answer.ts`, with what `hooks/run.ts` did before asking a rule:

```ts
import { existsSync } from "node:fs";
import { commitCommand, commitDirectory, missingDirectory } from "./commit";
import type { Context, HookInput } from "./context";
import { judge, type Place, remembered, rulesOf, type Verdict } from "./judge";
import { project, shell } from "./shell";
import { namesOf } from "./written-file";

const inputOf = (text: string): HookInput => {
  const input: HookInput = JSON.parse(text || "{}");
  const file = input.tool_input?.file_path;

  // On Windows the path arrives with backslashes, and every rule matches forward-slash
  // prefixes: left alone, each of them would silently allow what it exists to refuse.
  if (input.tool_input && typeof file === "string") {
    input.tool_input.file_path = file.replaceAll("\\", "/");
  }

  return input;
};

// A rule compares one path with the root of one repository. A file can go by several names, and the
// session may be open in another repository than the file's: the rules are asked about each name.
const placesOf = ({ input, directory }: { input: HookInput; directory: string }): Place[] => {
  const contexts = new Map<string, Context>();
  const contextOf = (at: string): Context => {
    const context = contexts.get(at) ?? remembered(shell({ directory: at }));

    contexts.set(at, context);

    return context;
  };
  const file = input.tool_input?.file_path;

  if (typeof file !== "string" || file === "") return [{ input, context: contextOf(directory) }];

  return namesOf({ file, cwd: directory }).map((name) => ({
    input: { ...input, tool_input: { ...input.tool_input, file_path: name.file } },
    context: contextOf(name.directory),
  }));
};

export const answer = (text: string): Verdict => {
  const input = inputOf(text);
  const rules = rulesOf.get(input.tool_name ?? "");

  // hooks.json and the table disagree: nothing would be judged, and nobody would know.
  if (!rules) {
    return { kind: "refuse", reason: `hook: no rule for the tool ${input.tool_name ?? "<none>"}` };
  }

  const command = input.tool_input?.command ?? "";
  const directory = commitDirectory({ command, cwd: input.cwd ?? project() });

  // Every rule asks git about a commit's directory, and git cannot start in one not there yet.
  if (commitCommand.test(command) && !existsSync(directory)) {
    return { kind: "refuse", reason: missingDirectory(directory) };
  }

  return judge({ rules, places: placesOf({ input, directory }) });
};
```

Replace `hooks/run.ts`. The rest is imported while it runs, which task 2 relies on:

```ts
#!/usr/bin/env bun
import { messageOf } from "../src/errors";
import type { Verdict } from "./judge";

const failed = (error: unknown): Verdict => ({
  kind: "refuse",
  reason: `hook failed: ${messageOf(error)}`,
});

const judged = async (): Promise<Verdict> => {
  try {
    // Imported here and not above, so that a package that is missing is told like any other failure.
    const { answer } = await import("./answer");

    return answer(await Bun.stdin.text());
  } catch (error) {
    return failed(error);
  }
};

const verdict = await judged();

if (verdict.kind === "refuse") {
  process.stderr.write(`${verdict.reason}\n`);
  process.exit(2);
}

if (verdict.kind === "ask") {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: verdict.reason,
      },
    }),
  );
}

process.exit(0);
```

In `hooks/hooks.json`, `PreToolUse` becomes:

```json
    "PreToolUse": [
      {
        "matcher": "Bash|PowerShell|Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "bun \"${CLAUDE_PLUGIN_ROOT}/hooks/run.ts\""
          }
        ]
      }
    ],
```

- [ ] **Run the tests to verify they pass**

```bash
bun run verify
```

Then compare with the hooks of `main`: the same calls, in repositories that differ by branch, staged
files and `check`, must get the same verdict and the same reasons from both.

- [ ] **Commit**

```bash
git add hooks tests/plugin.test.ts
git commit -m "Judge a call with every rule in one process"
```
