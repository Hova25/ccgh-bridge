import { describe, expect, it } from "bun:test";
import { fake } from "../fake-context";
import { decide } from "./protect-main-branch";

const onMain = fake({
  currentBranch: () => "main",
  hasCommits: () => true,
  configuration: () => ({}),
});
const onBranch = fake({
  currentBranch: () => "harness/2026-09-13-1529-bootstrap",
  configuration: () => ({}),
});
const onTrunk = fake({
  currentBranch: () => "trunk",
  hasCommits: () => true,
  configuration: () => ({ base: "trunk" }),
});

describe("protect-main-branch", () => {
  it("ignores a command that is not a commit", () => {
    expect(
      decide({ input: { tool_input: { command: "git status" } }, context: onMain }),
    ).toBeNull();
  });

  it("refuses a commit while main is checked out", () => {
    const refusal = decide({
      input: { tool_input: { command: "git commit -m 'x'" } },
      context: onMain,
    });

    expect(refusal).toMatch(/main/);
    expect(refusal).toMatch(/git switch -c/);
  });

  it("refuses a commit on the base ccgh.json names, and names it", () => {
    const refusal = decide({
      input: { tool_input: { command: "git commit -m 'x'" } },
      context: onTrunk,
    });

    expect(refusal).toMatch(/while trunk is checked out/);
    expect(refusal).toMatch(/-b <domain>\/<iteration> trunk/);
  });

  it("allows a commit on main when the base is another branch", () => {
    expect(
      decide({
        input: { tool_input: { command: "git commit -m 'x'" } },
        context: fake({ currentBranch: () => "main", configuration: () => ({ base: "trunk" }) }),
      }),
    ).toBeNull();
  });

  it("guards main, and never echoes it, when ccgh.json names a base that is not a branch name", () => {
    const refusal = decide({
      input: { tool_input: { command: "git commit -m 'x'" } },
      context: fake({
        currentBranch: () => "main",
        hasCommits: () => true,
        configuration: () => ({ base: "$(id)" }),
      }),
    });

    expect(refusal).toMatch(/while main is checked out/);
    expect(refusal).not.toContain("$(id)");
  });

  it("allows a commit on any other branch", () => {
    expect(
      decide({ input: { tool_input: { command: "git commit -m 'x'" } }, context: onBranch }),
    ).toBeNull();
  });

  it("sees a commit hidden inside a compound command", () => {
    expect(
      decide({
        input: { tool_input: { command: "git add -A && git commit -m 'x'" } },
        context: onMain,
      }),
    ).not.toBeNull();
  });

  it("ignores a commit mentioned inside a quoted message", () => {
    expect(
      decide({
        input: { tool_input: { command: "echo 'run git commit later'" } },
        context: onMain,
      }),
    ).toBeNull();
  });
});
