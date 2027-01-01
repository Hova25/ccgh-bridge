import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, toNamespacedPath } from "node:path";
import { spawnSync } from "./processes";

const author = ["-c", "user.name=Ada Lovelace", "-c", "user.email=ada@example.invalid"];

const git = ({ args, cwd }: { args: string[]; cwd: string }): string => {
  const { exitCode, stdout, stderr } = spawnSync(["git", ...author, ...args], { cwd });

  if (exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);

  return stdout.toString().trim();
};

const commit = ({ message, cwd }: { message: string; cwd: string }): string =>
  git({ args: ["commit", "-q", "--allow-empty", "-m", message], cwd });

const lifecycles = [
  { skill: "open-fix", branch: "fix/app/probe", directory: "fix-app-probe" },
  {
    skill: "ship-iteration",
    branch: "app/2026-01-01-0900-probe",
    directory: "app-2026-01-01-0900-probe",
  },
];

// From the merge to the end of the steps.
const lastStepOf = async (skill: string): Promise<string> => {
  const body = await readFile(join(import.meta.dir, "..", "skills", skill, "SKILL.md"), "utf8");

  return body.split(/^6\. /m)[1]?.split(/^(?:## |Never )/m)[0] ?? "";
};

const cleaningOf = ({ step, branch }: { step: string; branch: string }): string[][] => {
  const [, domain = "", name = ""] = /^(?:fix\/)?([^/]+)\/(.+)$/.exec(branch) ?? [];

  return [...step.matchAll(/```bash\n([\s\S]*?)```/g)]
    .flatMap(([, code = ""]) => code.split("\n"))
    .map((line) =>
      line
        .replaceAll("$target", `${domain}/${name}`)
        .replaceAll("$reference", branch)
        .replaceAll("<domain>", domain)
        .replaceAll(/<(?:slug|iteration)>/g, name)
        .trim(),
    )
    .filter((line) => line !== "")
    .map((line) => line.split(/\s+/));
};

// The pull request is merged on GitHub and its branch deleted there, and nothing has changed here.
const merged = async ({
  branch,
  directory,
}: {
  branch: string;
  directory: string;
}): Promise<{ clone: string; worktree: string }> => {
  const home = await mkdtemp(join(tmpdir(), "ccgh-merged-"));
  const seed = join(home, "seed");
  const origin = join(home, "origin.git");
  const clone = join(home, "clone");
  const github = join(home, "github");
  const worktree = join(home, "worktrees", directory);

  git({ args: ["init", "-q", "-b", "main", seed], cwd: home });
  await writeFile(join(seed, ".gitignore"), "node_modules/\n");
  git({ args: ["add", ".gitignore"], cwd: seed });
  commit({ message: "first", cwd: seed });
  git({ args: ["clone", "-q", "--bare", seed, origin], cwd: home });
  git({ args: ["clone", "-q", origin, clone], cwd: home });
  git({ args: ["worktree", "add", "-q", worktree, "-b", branch], cwd: clone });
  commit({ message: "work", cwd: worktree });
  git({ args: ["push", "-q", "-u", "origin", branch], cwd: worktree });

  git({ args: ["clone", "-q", origin, github], cwd: home });
  git({ args: ["merge", "-q", "--no-ff", "-m", "merge", `origin/${branch}`], cwd: github });
  git({ args: ["push", "-q", "origin", "main", `:${branch}`], cwd: github });

  return { clone, worktree };
};

describe.each(lifecycles)("merging at the end of $skill", ({ skill, branch, directory }) => {
  // Without -R, gh run from the clone removes the worktree that has the branch checked out.
  it("names the repository, so that gh leaves the clone and its worktrees alone", async () => {
    const [merge] = /^ *gh pr merge .*$/m.exec(await lastStepOf(skill)) ?? [];

    expect(merge).toMatch(/ -R <owner>\/<repo>(?: |$)/);
  });

  // Windows refuses a path longer than 260 characters unless git is told otherwise: it then takes
  // the worktree off its list and leaves its directory, half empty, behind.
  it("then removes the worktree and its branch, however long the paths it holds", async () => {
    const { clone, worktree } = await merged({ branch, directory });
    const deep = join(worktree, "node_modules", ...Array<string>(6).fill("a".repeat(40)));

    await mkdir(toNamespacedPath(deep), { recursive: true });
    await writeFile(toNamespacedPath(join(deep, "index.js")), "");

    const commands = cleaningOf({ step: await lastStepOf(skill), branch });

    expect(commands.length).toBeGreaterThan(0);

    for (const command of commands) {
      const { exitCode, stderr } = spawnSync(command, { cwd: clone });

      expect({ command, exitCode, stderr: exitCode === 0 ? "" : stderr.toString() }).toEqual({
        command,
        exitCode: 0,
        stderr: "",
      });
    }

    expect(existsSync(worktree)).toBe(false);
    expect(git({ args: ["branch", "--format=%(refname:short)"], cwd: clone })).toBe("main");
  });
});
