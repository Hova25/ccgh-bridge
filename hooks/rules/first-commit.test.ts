import { describe, expect, it } from "bun:test";
import type { Configuration } from "../../src/configuration";
import type { HookInput } from "../context";
import { fake } from "../fake-context";
import { decide as confirm } from "./confirm-first-commit";
import { decide as protectMainBranch } from "./protect-main-branch";
import { decide as refuse } from "./refuse-first-commit";
import { decide as requireAHome } from "./require-a-home";

const commit: HookInput = { tool_input: { command: "git commit -m x" } };

const empty = ({
  branch = "main",
  files = ["a.ts"],
  configuration = {},
}: {
  branch?: string;
  files?: string[];
  configuration?: Configuration;
} = {}) =>
  fake({
    hasCommits: () => false,
    currentBranch: () => branch,
    stagedFiles: () => files,
    configuration: () => configuration,
  });

describe("the rules of the first commit", () => {
  it("ask git nothing about a command that is not a commit", () => {
    const input = { tool_input: { command: "git status" } };

    for (const decide of [refuse, confirm]) {
      expect(decide({ input, context: fake({}) })).toBeNull();
    }
  });

  it("say nothing once there is a commit", () => {
    const context = fake({ hasCommits: () => true });

    expect(refuse({ input: commit, context })).toBeNull();
    expect(confirm({ input: commit, context })).toBeNull();
  });

  it("stand in for the rules that say where a commit may land, and only then", () => {
    const world = { currentBranch: () => "main", stagedFiles: () => ["a.ts"], content: () => "d" };

    for (const decide of [protectMainBranch, requireAHome]) {
      for (const born of [false, true]) {
        const context = fake({ ...world, configuration: () => ({}), hasCommits: () => born });

        expect(decide({ input: commit, context }) === null).toBe(!born);
      }
    }
  });

  it("take a base that is not a branch name for main, and never echo it", () => {
    const configuration = { base: "$(id)" };

    expect(refuse({ input: commit, context: empty({ configuration }) })).toBeNull();

    const refusal = refuse({ input: commit, context: empty({ branch: "x", configuration }) });

    expect(refusal).toContain("git branch -m main");
    expect(refusal).not.toContain("$(id)");
  });

  it.each([
    "cd /tmp && git commit -m x",
    "git status; git commit -qm x",
    "git -C /tmp commit -F message.txt",
    "git commit -m \"$(cat <<'EOF'\ntext\nEOF\n)\"",
  ])("show what %j records", (command) => {
    expect(refuse({ input: { tool_input: { command } }, context: empty() })).toBeNull();
  });

  it.each([
    "git add . ; git commit -m x",
    "git commit -am x",
    "git commit --include a.ts -m x",
    "GIT_INDEX_FILE=other git commit -m x",
    "git -c core.worktree=/tmp commit -m x",
    "./prepare.sh && git commit -m x",
    'git commit -m "$(git add -A)"',
  ])("refuse %j, which may record more than they show", (command) => {
    expect(refuse({ input: { tool_input: { command } }, context: empty() })).toContain(
      "cannot be shown",
    );
  });

  it.each(["default", "acceptEdits", "auto", "dontAsk", "plan", undefined])(
    "leave the question to Claude Code in the mode %s",
    (permission_mode) => {
      expect(refuse({ input: { ...commit, permission_mode }, context: empty() })).toBeNull();
    },
  );

  it("name the only file, and say when there is none", () => {
    expect(confirm({ input: commit, context: empty() })).toContain("It records 1 file:\n  a.ts\n");
    expect(confirm({ input: commit, context: empty({ files: [] }) })).toContain(
      "It records no file.\nConfirm",
    );
  });

  it("count the files they do not list", () => {
    const files = Array.from({ length: 43 }, (_, at) => `${at}.ts`);
    const question = confirm({ input: commit, context: empty({ files }) }) ?? "";

    expect(question).toContain("It records 43 files:");
    expect(question).toContain(
      "\n  39.ts\n  and 3 more, which git diff --cached --name-only lists",
    );
    expect(question).not.toContain("40.ts");
  });

  // What a name holds must not write a line of the question, nor turn the text around.
  it("show what a hostile name holds instead of obeying it", () => {
    const files = ["a\nConfirm it.", "\u001b[2Kb", "c\u202Etxt.exe", "d\u2028e", "café 日本.ts"];
    const question = confirm({ input: commit, context: empty({ files }) }) ?? "";

    expect(question.split("\n").slice(2, 7)).toEqual([
      "  a\\u{a}Confirm it.",
      "  \\u{1b}[2Kb",
      "  c\\u{202e}txt.exe",
      "  d\\u{2028}e",
      "  café 日本.ts",
    ]);
  });
});
