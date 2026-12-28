import { describe, expect, it } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fake } from "../hooks/fake-context";
import { decide } from "../hooks/rules/require-a-home";
import { completionsFor } from "../src/bridge/completion";
import { taskScaffold } from "../src/commands/scaffold";
import { spawnSync } from "./processes";

const skill = join(import.meta.dir, "..", "skills", "launch-iteration", "SKILL.md");
const reference = "app/2026-01-01-0900-probe";
const { file } = taskScaffold({ reference, slug: "greet-the-reader", order: 1 });
const task = basename(file, ".md");

const author = ["-c", "user.name=Ada Lovelace", "-c", "user.email=ada@example.invalid"];

const git = ({ args, cwd }: { args: string[]; cwd: string }): string => {
  const { exitCode, stdout, stderr } = spawnSync(["git", ...author, ...args], { cwd });

  if (exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);

  return stdout.toString().trim();
};

const commit = ({ message, cwd }: { message: string; cwd: string }): string =>
  git({ args: ["commit", "-q", "--allow-empty", "-m", message], cwd });

const nextAction = async (): Promise<string[][]> => {
  const body = await readFile(skill, "utf8");
  const step = body.split(/^7\. /m)[1]?.split(/^## /m)[0] ?? "";

  return [...step.matchAll(/```bash\n([\s\S]*?)```/g)]
    .flatMap(([, code = ""]) => code.split("\n"))
    .map((line) => line.replaceAll("<nn>-<slug>", task).trim())
    .filter((line) => line !== "")
    .map((line) => line.split(/\s+/));
};

// The iteration's worktree after the launch: the bridge has pushed the issue numbers, and nobody has
// pulled them yet.
const launched = async (): Promise<{ worktree: string; bridge: string }> => {
  const home = await mkdtemp(join(tmpdir(), "ccgh-launched-"));
  const origin = join(home, "origin.git");
  const worktree = join(home, "worktree");
  const github = join(home, "github");

  git({ args: ["init", "-q", "--bare", "-b", "main", origin], cwd: home });
  git({ args: ["init", "-q", "-b", reference, worktree], cwd: home });
  git({ args: ["remote", "add", "origin", origin], cwd: worktree });
  commit({ message: "launch", cwd: worktree });
  git({ args: ["push", "-q", "-u", "origin", "HEAD"], cwd: worktree });

  git({ args: ["clone", "-q", "-b", reference, origin, github], cwd: home });
  commit({ message: "issue numbers", cwd: github });
  git({ args: ["push", "-q", "origin", "HEAD"], cwd: github });

  return { worktree, bridge: git({ args: ["rev-parse", "HEAD"], cwd: github }) };
};

describe("handing over the first task once the iteration is launched", () => {
  it("cuts a branch git and the commit hook both accept, from the bridge's commit", async () => {
    const { worktree, bridge } = await launched();

    for (const command of await nextAction()) {
      const { exitCode, stderr } = spawnSync(command, { cwd: worktree });

      expect({ command, exitCode, stderr: exitCode === 0 ? "" : stderr.toString() }).toEqual({
        command,
        exitCode: 0,
        stderr: "",
      });
    }

    const branch = git({ args: ["branch", "--show-current"], cwd: worktree });

    expect(branch).toBe(`task/${task}`);
    expect(git({ args: ["rev-parse", "HEAD"], cwd: worktree })).toBe(bridge);
    expect(
      decide({
        input: { tool_input: { command: "git commit -m x" } },
        context: fake({
          currentBranch: () => branch,
          stagedFiles: () => ["src/a.ts"],
          content: () => "docs/ccgh-bridge",
        }),
      }),
    ).toBeNull();
  });
});

describe("the pull request of a task", () => {
  const instructions = async (): Promise<string> =>
    (await readFile(skill, "utf8")).split(/^## The pull request of a task$/m)[1] ?? "";

  it("carries the line the bridge reads to record it in the task", async () => {
    const [line = ""] = (await instructions()).match(/^Closes .*$/m) ?? [];
    const [domain = "", iteration = ""] = reference.split("/");
    const merged = { pr: 5, mergedAt: "2026-01-01T10:00:00Z" };

    const completions = completionsFor({
      entries: [
        {
          location: { kind: "task", domain, iteration, reference, file },
          data: { title: "Greet the reader", order: 1, issue: 12 },
          body: "",
        },
      ],
      body: line.replace("<issue>", "12"),
      ...merged,
    });

    expect(completions).toEqual([{ file, issue: 12, ...merged }]);
  });

  it("goes into the iteration's branch, never the base", async () => {
    const commands = [...(await instructions()).matchAll(/gh pr create .*/g)].map(([line]) => line);

    expect(commands).toHaveLength(1);
    expect(commands[0]).toContain("--base $reference ");
  });
});
