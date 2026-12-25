import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { claudeCodeFinding, minimumClaudeCode } from "./claude-code";
import type { Run } from "./default-branch";

const [major = 0, minor = 0, patch = 0] = minimumClaudeCode.split(".").map(Number);
const answered = (answer: string) =>
  claudeCodeFinding({ run: () => `${answer} (Claude Code)`, cwd: "/r" });

describe("claudeCodeFinding", () => {
  it.each([
    minimumClaudeCode,
    `${major}.${minor}.${patch + 1}`,
    // Longer than the minimum, and sorted before it as text.
    `${major}.${minor}.1000`,
    `${major}.${minor + 1}.0`,
    `${major + 1}.0.0`,
  ])("accepts %s", (version) => {
    const { verdict, text } = answered(version);

    expect(verdict).toBe("ok");
    expect(text).toContain(version);
  });

  it.each([
    `${major}.${minor}.${patch - 1}`,
    // Sorted after the minimum as text.
    `${major}.${minor}.99`,
    `${major}.${minor - 1}.1000`,
    `${major - 1}.1000.1000`,
    `${minimumClaudeCode}-beta.1`,
  ])("warns that %s is too old, says what that costs and how to update", (version) => {
    const { verdict, text } = answered(version);

    expect(verdict).toBe("warn");
    expect(text).toContain(version);
    expect(text).toContain(minimumClaudeCode);
    expect(text).toContain("goes ahead");
    expect(text).toContain("claude update");
  });

  it.each(["", "Claude Code", "not a version 2.1", "error: 9.9.9 is not installed"])(
    "says the version is unknown when the answer is %p, rather than guess",
    (answer) => {
      const { verdict, text } = claudeCodeFinding({ run: () => answer, cwd: "/r" });

      expect(verdict).toBe("?");
      expect(text).toContain("version unknown");
      expect(text).toContain(minimumClaudeCode);
    },
  );

  it("says the version is unknown when claude cannot be started", () => {
    const run: Run = () => {
      throw new Error("not found");
    };

    expect(claudeCodeFinding({ run, cwd: "/r" }).verdict).toBe("?");
  });

  it("asks for the version alone, and does not wait for ever", () => {
    const seen: Parameters<Run>[0][] = [];

    claudeCodeFinding({
      run: (input) => {
        seen.push(input);

        return "";
      },
      cwd: "/somewhere",
    });

    expect(seen).toEqual([
      { command: "claude", args: ["--version"], cwd: "/somewhere", timeout: 10_000 },
    ]);
  });
});

describe("the README", () => {
  it("asks for the version ccgh doctor checks", async () => {
    const readme = await readFile(join(import.meta.dir, "..", "README.md"), "utf8");
    const named = [...readme.matchAll(/Claude Code (\d+\.\d+\.\d+)/g)].map((match) => match[1]);

    expect(named).toEqual([minimumClaudeCode]);
  });
});
