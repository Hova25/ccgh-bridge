import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "./processes";

const skill = join(import.meta.dir, "..", "skills", "validate-iteration", "SKILL.md");
const domain = "app";
const iteration = "2026-01-01-0900-probe";
const branch = `${domain}/${iteration}`;

const author = ["-c", "user.name=Ada Lovelace", "-c", "user.email=ada@example.invalid"];

const git = ({ args, cwd }: { args: string[]; cwd: string }): string => {
  const { exitCode, stdout, stderr } = spawnSync(["git", ...author, ...args], { cwd });

  if (exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);

  return stdout.toString().trim();
};

const commit = ({ message, cwd }: { message: string; cwd: string }): string =>
  git({ args: ["commit", "-q", "--allow-empty", "-m", message], cwd });

const handBack = async (): Promise<string[][]> => {
  const body = await readFile(skill, "utf8");
  const step = body.split(/^8\. /m)[1]?.split(/^9\. /m)[0] ?? "";

  return [...step.matchAll(/```bash\n([\s\S]*?)```/g)]
    .flatMap(([, code = ""]) => code.split(/\n|&&/))
    .map((line) =>
      line
        .replaceAll('"$(ccgh base)"', "main")
        .replaceAll("$reference", branch)
        .replaceAll("<domain>", domain)
        .replaceAll("<iteration>", iteration)
        .trim(),
    )
    .filter((line) => line !== "")
    .map((line) => line.split(/\s+/));
};

// The pull request is merged on GitHub and its branch deleted there. Run in the worktree, `gh`
// leaves the worktree and the local branch alone.
const merged = async (): Promise<{ worktree: string; base: string }> => {
  const home = await mkdtemp(join(tmpdir(), "ccgh-hand-back-"));
  const clone = join(home, "clone");
  const origin = join(home, "origin.git");
  const github = join(home, "github");
  const worktree = join(home, "worktrees", `${domain}-${iteration}`);

  git({ args: ["init", "-q", "-b", "main", clone], cwd: home });
  commit({ message: "first", cwd: clone });
  git({ args: ["clone", "-q", "--bare", clone, origin], cwd: home });
  git({ args: ["remote", "add", "origin", origin], cwd: clone });
  git({ args: ["worktree", "add", "-q", worktree, "-b", branch], cwd: clone });
  commit({ message: "specification", cwd: worktree });
  git({ args: ["push", "-q", "-u", "origin", branch], cwd: worktree });

  git({ args: ["clone", "-q", origin, github], cwd: home });
  git({ args: ["merge", "-q", "--no-ff", "-m", "merge", `origin/${branch}`], cwd: github });
  git({ args: ["push", "-q", "origin", "main", `:${branch}`], cwd: github });

  return { worktree, base: git({ args: ["rev-parse", "main"], cwd: github }) };
};

describe("handing the iteration back once it is validated", () => {
  // Windows does not delete the directory a session stands in: git empties it, then fails, and
  // every hook refuses the commands of a session left outside any repository.
  it("leaves the session in its worktree, on the iteration's branch at the updated base", async () => {
    const { worktree, base } = await merged();

    for (const command of await handBack()) {
      const { exitCode, stderr } = spawnSync(command, { cwd: worktree });

      expect({ command, exitCode, stderr: exitCode === 0 ? "" : stderr.toString() }).toEqual({
        command,
        exitCode: 0,
        stderr: "",
      });
    }

    expect(existsSync(join(worktree, ".git"))).toBe(true);
    expect(git({ args: ["branch", "--show-current"], cwd: worktree })).toBe(branch);
    expect(git({ args: ["rev-parse", "HEAD"], cwd: worktree })).toBe(base);
  });

  it("loses no commit the pull request did not carry", async () => {
    const { worktree } = await merged();

    commit({ message: "unpushed", cwd: worktree });

    const exits = (await handBack()).map(
      (command) => spawnSync(command, { cwd: worktree }).exitCode,
    );

    expect(exits.at(-1)).not.toBe(0);
    expect(git({ args: ["log", "-1", "--format=%s"], cwd: worktree })).toBe("unpushed");
  });

  it("merges from the worktree, since gh removes it when run from anywhere else", async () => {
    const body = await readFile(skill, "utf8");
    const step = body.split(/^7\. /m)[1]?.split(/^8\. /m)[0] ?? "";

    expect(step).toMatch(/from the iteration's\s+worktree/);
    expect(body).not.toMatch(/^ *git worktree remove/m);
  });
});
