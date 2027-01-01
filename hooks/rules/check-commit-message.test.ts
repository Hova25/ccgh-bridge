import { describe, expect, it } from "bun:test";
import type { Context } from "../context";
import { fake } from "../fake-context";
import { decide } from "./check-commit-message";

const record = "2027-01-01-1040-judge-where-a-command-writes";
const files = new Set([
  "/repo/docs/notes",
  "/repo/docs/notes/plugin",
  `/repo/docs/notes/plugin/fixes/${record}.md`,
]);
const good = `fix(plugin): judge where a command writes\n\nwhy\n\nRecord: ${record}`;

const world = (given: Partial<Context> = {}): Context =>
  fake({
    configuration: () => ({}),
    hasCommits: () => true,
    isMerging: () => false,
    commitMessageHook: () => "absent",
    repository: () => "/repo",
    content: () => "docs/notes",
    fileExists: (file) => files.has(file),
    stagedChanges: () => ["src/a.ts"],
    textOf: () => null,
    ...given,
  });

const said = ({
  command,
  tool = "Bash",
  given,
}: {
  command: string;
  tool?: string;
  given?: Partial<Context>;
}): string | null =>
  decide({ input: { tool_name: tool, tool_input: { command } }, context: world(given) });

const bad = "git commit -m x";

describe("check-commit-message", () => {
  it("allows a message that follows the format, however it is given", () => {
    expect(said({ command: `git commit -F - <<'EOF'\n${good}\nEOF` })).toBeNull();
    expect(said({ command: `git commit -m "$(cat <<'EOF'\n${good}\nEOF\n)"` })).toBeNull();
    expect(said({ command: `git commit -m @'\n${good}\n'@`, tool: "PowerShell" })).toBeNull();
    expect(said({ command: "git commit -F m.txt", given: { textOf: () => good } })).toBeNull();
    expect(
      said({
        command: `git commit -F m.txt --trailer "Record: ${record}"`,
        given: { textOf: () => "fix(plugin): judge where a command writes\n\nwhy\n" },
      }),
    ).toBeNull();
  });

  it("refuses another, with every fault, the format and the way out", () => {
    const reason = said({ command: bad });

    expect(reason).toStartWith("Refusing this commit message:\n- The title is not");
    expect(reason).toContain("- No description says why");
    expect(reason).toContain("- No `Record:` line");
    expect(reason).toContain("<type>(<domain>): <subject, in the imperative>");
    expect(reason).toContain('"commits": { "convention": false }');
  });

  it("refuses a message it cannot read, saying how to write it", () => {
    for (const command of ['git commit -m "$m"', "git commit", "git commit -F gone.txt"]) {
      const reason = said({ command });

      expect(reason, command).toContain("- It cannot be read: ");
      expect(reason, command).toContain("a heredoc whose delimiter is quoted");
    }
  });

  it("judges every commit of a command", () => {
    expect(said({ command: `git commit -F - <<'EOF'\n${good}\nEOF\n${bad}` })).not.toBeNull();
    expect(said({ command: `git commit --amend --no-edit; ${bad}` })).not.toBeNull();
  });

  it("says nothing of a commit that keeps its message, nor of another command", () => {
    expect(said({ command: "git commit --amend --no-edit" })).toBeNull();
    expect(
      decide({ input: { tool_name: "Bash", tool_input: { command: "ls" } }, context: fake({}) }),
    ).toBeNull();
  });

  it("asks no record for content that belongs to none, when it can tell what is committed", () => {
    const command = `git commit -m "docs(plugin): decide" -m why`;
    const given = { stagedChanges: () => ["docs/notes/plugin/decisions/001-x.md"] };

    expect(said({ command, given })).toBeNull();
    expect(said({ command: `git add . && ${command}`, given })).toContain("No `Record:` line");
    expect(said({ command: `${command}; ${command}`, given })).toContain("No `Record:` line");
  });

  it.each<[string, Partial<Context>]>([
    [
      "the project turns the convention off",
      { configuration: () => ({ commits: { convention: false } }) },
    ],
    ["there is no commit yet", { hasCommits: () => false }],
    ["a merge is being concluded", { isMerging: () => true }],
    ["ccgh was never adopted", { fileExists: () => false }],
    ["the project checks its messages itself", { commitMessageHook: () => "active" }],
  ])("steps aside when %s", (_, given) => {
    expect(said({ command: bad, given })).toBeNull();
  });

  it("judges when it cannot tell whether the project checks its messages", () => {
    expect(said({ command: bad, given: { commitMessageHook: () => "unknown" } })).not.toBeNull();
  });

  describe('with the convention set to "always"', () => {
    const always: Partial<Context> = {
      configuration: () => ({ commits: { convention: "always" } }),
      commitMessageHook: () => "active",
    };

    it("judges beside a git hook that checks the messages too", () => {
      expect(said({ command: bad, given: always })).toContain("Refusing this commit message");
      expect(said({ command: `git commit -F - <<'EOF'\n${good}\nEOF`, given: always })).toBeNull();
    });

    it.each<[string, Partial<Context>]>([
      ["there is no commit yet", { hasCommits: () => false }],
      ["a merge is being concluded", { isMerging: () => true }],
      ["ccgh was never adopted", { fileExists: () => false }],
    ])("still steps aside when %s", (_, given) => {
      expect(said({ command: bad, given: { ...always, ...given } })).toBeNull();
    });
  });
});
