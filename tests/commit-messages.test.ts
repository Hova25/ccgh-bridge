import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { commitMessagesOf } from "../hooks/commit-messages";
import { commitFormat, commitTypes, faultsOf } from "../src/commit-message";

const root = join(import.meta.dir, "..");
const dated = "2026-01-01-0900-probe";
const files = new Set([
  "docs/app",
  `docs/app/fixes/${dated}.md`,
  `docs/app/iterations/${dated}/spec.md`,
]);

const filled = (command: string): string =>
  command
    .replaceAll(/^ {3}/gm, "")
    .replaceAll("<type>", "fix")
    .replaceAll("<domain>", "app")
    .replaceAll(/<iteration>|<yyyy-mm-dd-HHMM>-<slug>/g, dated)
    .replaceAll(/: <what [^>]*>/g, ": judge a command")
    .replaceAll(/<Why[^>]*>/g, "It was wrong.");

const commitsOf = async (skill: string): Promise<string[]> => {
  const body = await readFile(join(root, "skills", skill, "SKILL.md"), "utf8");

  return [...body.matchAll(/```bash\n([\s\S]*?)```/g)]
    .map(([, code = ""]) => filled(code))
    .filter((code) => /^git commit/m.test(code));
};

describe("the commit a skill gives", () => {
  // Claude copies it, so a hook would refuse what ccgh itself told it to write.
  it.each(["open-fix", "open-iteration", "validate-iteration", "launch-iteration"])(
    "follows the format in %s",
    async (skill) => {
      const commands = await commitsOf(skill);

      expect(commands).toHaveLength(1);

      const [message] = commitMessagesOf({
        tool_name: "Bash",
        tool_input: { command: commands[0] as string },
      });

      expect(
        message?.kind === "text"
          ? faultsOf({
              message: message.text,
              content: "docs",
              changed: null,
              exists: (file) => files.has(file),
            })
          : message,
      ).toEqual([]);
    },
  );
});

describe("the format CLAUDE.md shows", () => {
  it("is the one a refusal shows, with every type", async () => {
    const template = await readFile(join(root, "src", "templates", "claude-md.md"), "utf8");

    expect(template).toContain(`\`\`\`\n${commitFormat}\n\`\`\``);

    for (const type of commitTypes) expect(template, type).toContain(`\`${type}\``);
  });
});
