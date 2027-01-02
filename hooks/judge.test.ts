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
        "check-commit-message",
        "check-staged-files",
        "confirm-first-commit",
        "enforce-iteration-isolation",
        "enforce-language",
        "protect-main-branch",
        "refuse-bash-writes-to-content",
        "refuse-first-commit",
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

  it("lets two rules ask, and one wait", () => {
    const all = [...new Set([...rulesOf.values()].flat())];

    expect(all.filter(({ asks }) => asks).map(({ name }) => name)).toEqual([
      "confirm-first-commit",
      "require-decision-notice",
    ]);
    expect(all.filter(({ slow }) => slow).map(({ name }) => name)).toEqual(["check-staged-files"]);
  });

  // Rules that share a process must not lean on one another: together they say what each says alone.
  const world = (branch: string, staged: string[]): Context =>
    fake({
      currentBranch: () => branch,
      hasCommits: () => true,
      stagedFiles: () => staged,
      stagedChanges: () => staged,
      check: () => "",
      content: () => "docs/notes",
      repository: () => "/repo",
      fileExists: () => true,
      textOf: () => "",
      isMerging: () => false,
      commitMessageHook: () => "absent",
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
      call: { file_path: "docs/notes/a.md", content: "---\nissue: 3\n---\navec pour" },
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
        hasCommits: answer({ name: "commits", value: true }),
        stagedFiles: answer({ name: "staged", value: [] }),
        content: answer({ name: "content", value: "docs" }),
        repository: answer({ name: "repository", value: "/repo" }),
        configuration: answer({ name: "configuration", value: {} }),
      }),
    );

    for (let time = 0; time < 3; time += 1) {
      expect(context.currentBranch()).toBe("main");
      expect(context.hasCommits()).toBe(true);
      expect(context.stagedFiles()).toEqual([]);
      expect(context.content()).toBe("docs");
      expect(context.repository()).toBe("/repo");
      expect(context.configuration()).toEqual({});
    }

    expect(asked).toEqual([
      "branch",
      "commits",
      "staged",
      "content",
      "repository",
      "configuration",
    ]);
  });
});
