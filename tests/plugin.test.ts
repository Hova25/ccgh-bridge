import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";
import { rulesOf } from "../hooks/judge";
import { spawnSync } from "./processes";

const root = fileURLToPath(new URL("..", import.meta.url));

const manifest = async (): Promise<Record<string, unknown>> =>
  JSON.parse(await readFile(join(root, ".claude-plugin/plugin.json"), "utf8"));

const skills = async (): Promise<string[]> => (await readdir(join(root, "skills"))).sort();

describe("the manifest", () => {
  it("names the plugin after the command, because the name prefixes every skill", async () => {
    expect((await manifest()).name).toBe("ccgh");
  });

  it("carries a description and a version", async () => {
    const parsed = await manifest();

    expect(typeof parsed.description).toBe("string");
    expect(parsed.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe("every skill", () => {
  it("is one of the eight, and all eight are here", async () => {
    expect(await skills()).toEqual([
      "decompose-into-tasks",
      "launch-iteration",
      "open-fix",
      "open-iteration",
      "ship-iteration",
      "validate-iteration",
      "write-brainstorm",
      "write-spec",
    ]);
  });

  it("is a directory holding a SKILL.md", async () => {
    for (const name of await skills()) {
      const body = await readFile(join(root, "skills", name, "SKILL.md"), "utf8");

      expect(body.startsWith("---\n"), name).toBe(true);
    }
  });

  it("declares a name matching its directory, and a description", async () => {
    for (const name of await skills()) {
      const body = await readFile(join(root, "skills", name, "SKILL.md"), "utf8");

      expect(body, name).toContain(`name: ${name}`);
      expect(body.match(/^description: \S.*$/m), name).not.toBeNull();
    }
  });

  it("promises nothing that does not exist", async () => {
    for (const name of await skills()) {
      const body = await readFile(join(root, "skills", name, "SKILL.md"), "utf8");

      expect(body, name).not.toMatch(/does not exist yet|not built yet/i);
    }
  });

  // A skill is shared by every repository that installs the plugin, so a branch name written in
  // one is right for some of them only. The command asks the repository instead, quoted so that
  // the answer stays one argument.
  it("names no branch in the commands it hands the model, and asks ccgh for the base", async () => {
    for (const name of await skills()) {
      const body = await readFile(join(root, "skills", name, "SKILL.md"), "utf8");
      const blocks = [...body.matchAll(/```bash\n([\s\S]*?)```/g)].map(([, code = ""]) => code);

      for (const code of blocks) {
        expect(code, name).not.toMatch(/\bmain\b/);
        expect(code.replaceAll('"$(ccgh base)"', ""), name).not.toContain("$(ccgh base)");
      }
    }

    for (const name of ["open-fix", "open-iteration", "validate-iteration", "ship-iteration"]) {
      const body = await readFile(join(root, "skills", name, "SKILL.md"), "utf8");

      expect(body, name).toContain('"$(ccgh base)"');
    }
  });

  it("names no command and no path from the repository this came from", async () => {
    for (const name of await skills()) {
      const body = await readFile(join(root, "skills", name, "SKILL.md"), "utf8");

      expect(body, name).not.toContain("pnpm --filter");
      expect(body, name).not.toContain("src/content");
    }
  });
});

describe("what the overhaul taught, in the skills", () => {
  const bodies = async (): Promise<{ skill: string; body: string }[]> =>
    Promise.all(
      (await skills()).map(async (skill) => ({
        skill,
        body: await readFile(join(root, "skills", skill, "SKILL.md"), "utf8"),
      })),
    );

  // The commit hooks read the index before the command runs, so what the same command stages is
  // invisible to them.
  it("commits in a command of its own, never beside the git add", async () => {
    for (const { skill, body } of await bodies()) {
      for (const [, code = ""] of body.matchAll(/```bash\n([\s\S]*?)```/g)) {
        expect(/git add/.test(code) && /git commit/.test(code), `${skill}: ${code}`).toBe(false);
      }
    }

    expect(await readFile(join(root, "src/templates/claude-md.md"), "utf8")).toMatch(
      /`git commit` in a command\s+of its own/,
    );
  });

  it("merges only the head that was judged", async () => {
    for (const { skill, body } of await bodies()) {
      for (const [line] of body.matchAll(/^ *gh pr merge .*$/gm)) {
        expect(line, skill).toContain("--match-head-commit <sha>");
      }
    }

    for (const name of ["open-fix", "ship-iteration", "validate-iteration"]) {
      const body = (await bodies()).find(({ skill }) => skill === name)?.body;

      expect(body, name).toMatch(/^ *gh pr merge /m);
    }
  });

  // Between double quotes the shell runs whatever stands between backquotes.
  it("hands a pull request its body as a file", async () => {
    for (const { skill, body } of await bodies()) {
      expect(body, skill).not.toMatch(/--body(?!-file)/);
    }
  });

  it("frees a task's branch before the merge that deletes it", async () => {
    const launch = (await bodies()).find(({ skill }) => skill === "launch-iteration")?.body;

    expect(launch).toMatch(/--delete-branch/);
    expect(launch).toMatch(/switch the\s+worktree back/);
  });

  it("keeps what superpowers produces inside the iteration", async () => {
    const open = (await bodies()).find(({ skill }) => skill === "open-iteration")?.body;

    expect(open).toMatch(/not under\s+`docs\/superpowers\/`/);
  });
});

describe("a skill that names another plugin", () => {
  const borrowed = async (): Promise<{ skill: string; plugin: string }[]> => {
    const found: { skill: string; plugin: string }[] = [];

    for (const skill of await skills()) {
      const body = await readFile(join(root, "skills", skill, "SKILL.md"), "utf8");

      for (const [, plugin = ""] of body.matchAll(/`\/?([a-z][a-z0-9-]*):[a-z][a-z0-9-]*`/g)) {
        if (plugin !== "ccgh") found.push({ skill, plugin });
      }
    }

    return found;
  };

  it("is found, so that the tests below read what they mean to", async () => {
    expect(await borrowed()).toContainEqual({ skill: "open-iteration", plugin: "superpowers" });
  });

  // Nothing installs that plugin, so a reader has to learn of it from the README.
  it("has it listed as recommended among the README's requirements", async () => {
    const readme = await readFile(join(root, "README.md"), "utf8");
    const requirements = readme.split("\n## Requirements\n")[1]?.split("\n## ")[0] ?? "";

    for (const { skill, plugin } of await borrowed()) {
      expect(requirements, skill).toContain(plugin);
    }

    expect(requirements).toMatch(/recommended/i);
  });

  it("says what to do when it is not installed", async () => {
    const body = await readFile(join(root, "skills", "open-iteration", "SKILL.md"), "utf8");

    expect(body).toMatch(/not\s+installed/);
    expect(body).toMatch(/one\s+question\s+at\s+a\s+time/);
  });
});

describe("validating an iteration", () => {
  // The merge used to follow the pull request at once, before any check had run on it, so a
  // validation that broke the content reached the base branch unread.
  it("waits for the pull request's checks and merges only the head they judged", async () => {
    const body = await readFile(join(root, "skills", "validate-iteration", "SKILL.md"), "utf8");
    const wait = body.indexOf("ccgh checks <number>");
    const merge = body.indexOf(
      "gh pr merge <number> --merge --match-head-commit <sha> --delete-branch",
    );

    expect(wait).toBeGreaterThan(-1);
    expect(merge).toBeGreaterThan(wait);
    expect(body).not.toContain("gh pr merge --merge");
    expect(body).not.toContain("not a second gate");
  });
});

describe("launching an iteration", () => {
  // The skill said the promotion was committed and pushed on its own, by a workflow that does
  // not exist: `ccgh promote` only writes the specification, and nothing pushed meant no issue.
  it("commits and pushes the promotion, then names the workflow that opens the issues", async () => {
    const body = await readFile(join(root, "skills", "launch-iteration", "SKILL.md"), "utf8");
    const promote = body.indexOf("ccgh promote $reference --to active\n");
    const push = body.indexOf("git push");

    expect(promote).toBeGreaterThan(-1);
    expect(push).toBeGreaterThan(promote);
    expect(body).toContain('git commit -m "docs(<domain>): launch <iteration>"');
    expect(body).toContain("`ccgh-push`");
    expect(existsSync(join(root, "src", "workflows", "ccgh-push.yml"))).toBe(true);
    expect(body).not.toContain("documentation-to-github");
  });

  it("is not told by any skill that the bridge is still to be built", async () => {
    for (const skill of await skills()) {
      const body = await readFile(join(root, "skills", skill, "SKILL.md"), "utf8");

      expect({ skill, stale: /iteration\s+that\s+builds\s+the\s+bridge/.test(body) }).toEqual({
        skill,
        stale: false,
      });
    }
  });
});

describe("the hook wiring", () => {
  const registrations = async (): Promise<Array<{ type: string; command: string }>> => {
    const parsed = JSON.parse(await readFile(join(root, "hooks/hooks.json"), "utf8"));

    return Object.values(parsed.hooks as Record<string, Array<{ hooks: never[] }>>)
      .flat()
      .flatMap((matcher) => matcher.hooks);
  };

  it("checks for Bun when a session starts, with a hook that needs no Bun to run", async () => {
    const parsed = JSON.parse(await readFile(join(root, "hooks/hooks.json"), "utf8"));
    const starting = (parsed.hooks.SessionStart as Array<{ hooks: Array<{ command: string }> }>)
      .flatMap((matcher) => matcher.hooks)
      .map((hook) => hook.command);

    // The variable is Claude Code's, expanded by the shell that runs the hook, not by JavaScript.
    const pluginRoot = ["$", "{CLAUDE_PLUGIN_ROOT}"].join("");

    expect(starting).toEqual([`sh "${pluginRoot}/hooks/require-bun.sh"`]);
    expect(await Bun.file(join(root, "hooks/require-bun.sh")).exists()).toBe(true);
  });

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

  it("starts one hook before a call, for exactly the tools that have rules, and blocks when it fails", async () => {
    const parsed = JSON.parse(await readFile(join(root, "hooks/hooks.json"), "utf8"));
    const pluginRoot = ["$", "{CLAUDE_PLUGIN_ROOT}"].join("");

    expect(parsed.hooks.PreToolUse).toEqual([
      {
        matcher: [...rulesOf.keys()].join("|"),
        hooks: [
          {
            type: "command",
            // sh reads the guard between the two `set`; PowerShell, which Claude Code uses on Windows
            // without Git Bash, reads it as one string, and exits with what bun answered.
            command: `set \\"; command -v bun >/dev/null 2>&1 || exit 0; set \\"; bun "${pluginRoot}/hooks/run.ts"; exit $LASTEXITCODE`,
            timeout: 1800,
            onFailure: "block",
          },
        ],
      },
    ]);
  });

  it("names a command that resolves to a file", async () => {
    for (const hook of await registrations()) {
      const script = hook.command.match(/\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/)?.[1] ?? "";

      expect(hook.type).toBe("command");
      expect(script, hook.command).not.toBe("");
      expect(await Bun.file(join(root, script)).exists(), hook.command).toBe(true);
    }
  });

  it("formats what the model writes after each Write and Edit, within a bounded time", async () => {
    const parsed = JSON.parse(await readFile(join(root, "hooks/hooks.json"), "utf8"));
    const pluginRoot = ["$", "{CLAUDE_PLUGIN_ROOT}"].join("");

    expect(parsed.hooks.PostToolUse).toEqual([
      {
        matcher: "Write|Edit",
        hooks: [{ type: "command", command: `bun "${pluginRoot}/hooks/format.ts"`, timeout: 30 }],
      },
    ]);
  });
});

describe("the marketplace entry", () => {
  const marketplace = async (): Promise<{
    name: string;
    plugins: Array<{ name: string; source: string }>;
  }> => JSON.parse(await readFile(join(root, ".claude-plugin/marketplace.json"), "utf8"));

  it("points at a plugin that exists, by the name the manifest declares", async () => {
    const entry = await marketplace();

    expect(entry.plugins).toHaveLength(1);
    expect(entry.plugins[0]?.name).toBe((await manifest()).name as string);
  });

  it("is the marketplace this repository's settings enable", async () => {
    const entry = await marketplace();
    const settings = JSON.parse(await readFile(join(root, ".claude/settings.json"), "utf8"));

    expect(Object.keys(settings.extraKnownMarketplaces)).toEqual([entry.name]);
    expect(Object.keys(settings.enabledPlugins)).toEqual([
      `${entry.plugins[0]?.name}@${entry.name}`,
    ]);
  });

  // Claude Code knows one source for each marketplace name, for the whole machine: a local one here
  // would replace the published ccgh in every other project.
  it("is taken from GitHub here too, as every other project takes it", async () => {
    const settings = JSON.parse(await readFile(join(root, ".claude/settings.json"), "utf8"));

    expect(settings.extraKnownMarketplaces["ccgh-bridge"].source).toEqual({
      source: "github",
      repo: "Hova25/ccgh-bridge",
    });
  });
});

describe("the site", () => {
  const sourceFiles = async (directory: string): Promise<string[]> => {
    const found: string[] = [];

    for (const item of await readdir(directory, { withFileTypes: true })) {
      const full = join(directory, item.name);

      if (item.isDirectory()) found.push(...(await sourceFiles(full)));
      else found.push(full);
    }

    return found;
  };

  it("carries no name from the repository this came from", async () => {
    const directories = [join(root, "site", "src"), join(root, "src", "docs")];

    for (const file of (await Promise.all(directories.map(sourceFiles))).flat()) {
      expect(await readFile(file, "utf8"), file).not.toMatch(/nauvia/i);
    }
  });

  it("has a page for every kind the validator accepts", async () => {
    const pages = (await sourceFiles(join(root, "site", "src", "pages")))
      .map((file) =>
        file
          .slice(join(root, "site", "src", "pages").length + 1)
          .split(sep)
          .join("/"),
      )
      .sort();

    expect(pages).toEqual([
      "[domain]/[iteration]/[task].astro",
      "[domain]/[iteration]/brainstorm.astro",
      "[domain]/[iteration]/index.astro",
      "[domain]/decisions/[record].astro",
      "[domain]/fixes/[fix].astro",
      "[domain]/guide/[page].astro",
      "[domain]/index.astro",
      "index.astro",
      "search-index.json.ts",
    ]);
  });
});

describe("the workflows", () => {
  it("are the ones ccgh init writes, pointed at this repository's own action", async () => {
    const directory = join(root, ".github", "workflows");
    const written = (await readdir(directory)).filter((name) => name.startsWith("ccgh-")).sort();

    expect(written).toContain("ccgh-validate.yml");
    expect(written).toContain("ccgh-push.yml");
    expect(written).toContain("ccgh-sync.yml");

    for (const name of written.filter((file) => file !== "ccgh-action.yml")) {
      const body = await readFile(join(directory, name), "utf8");

      expect(body.startsWith("# written by ccgh init"), name).toBe(true);
      expect(body, name).toContain("uses: ./");
    }
  });
});

describe("verifying on the systems validate does not run on", () => {
  type Verify = {
    on: Record<string, unknown>;
    jobs: Record<
      string,
      {
        "runs-on": string;
        strategy: { "fail-fast": boolean; matrix: { os: string[] } };
        steps: { run?: string }[];
      }
    >;
  };

  it("runs bun run verify, and only that, on Windows and macOS", async () => {
    const file = await readFile(join(root, ".github/workflows/verify.yml"), "utf8");
    const { on, jobs } = load(file) as Verify;
    const job = jobs.verify;

    expect(Object.keys(on).sort()).toEqual(["pull_request", "push"]);
    expect(job?.["runs-on"]).toContain("matrix.os");
    expect(job?.strategy.matrix.os).toEqual(["windows-latest", "macos-latest"]);
    // One system failing must not hide what the other says.
    expect(job?.strategy["fail-fast"]).toBe(false);
    expect(job?.steps.flatMap(({ run }) => run ?? [])).toEqual([
      "bun install --frozen-lockfile",
      "bun run verify",
    ]);
    expect(file).not.toContain("continue-on-error");
  });
});

describe("the version", () => {
  it("is a whole version, not the placeholder it started as", async () => {
    const declared = (await manifest()).version as string;

    expect(declared).toMatch(/^\d+\.\d+\.\d+$/);
    expect(declared).not.toBe("0.1.0");
  });

  it("agrees with the release tag this commit carries, when it carries one", async () => {
    const declared = (await manifest()).version as string;
    const pointing = spawnSync(["git", "tag", "--points-at", "HEAD"], { cwd: root });
    const tags = pointing.stdout
      .toString()
      .split("\n")
      .filter((line) => /^v\d+\.\d+\.\d+$/.test(line));

    // Silent on an ordinary commit; it refuses the one case that matters, which is a release
    // tag on a commit whose manifest says something else.
    for (const tag of tags) expect(tag).toBe(`v${declared}`);
  });
});

describe("the README", () => {
  it("does not say something is unpublished once it is", async () => {
    const readme = await readFile(join(root, "README.md"), "utf8");

    // It has drifted twice: a README that is false about installation is worse than one that
    // says nothing.
    expect(readme).not.toMatch(/nothing is installable|not published yet|does not exist/i);
  });

  it("says what a commit the bridge pushes does not trigger", async () => {
    const readme = await readFile(join(root, "README.md"), "utf8");

    expect(readme).toContain("starts no workflow run");
    expect(readme).toContain("with no job");
  });
});

describe("taking a request for work", () => {
  const read = (path: string) => readFile(join(root, path), "utf8");

  it("is described in the lifecycle rules init writes", async () => {
    const block = await read("src/templates/claude-md.md");

    expect(block).toContain("ccgh scaffold domain <name>");
    expect(block).toMatch(/one line/);
    expect(block).toMatch(/one or two files/);
  });

  it("lets both skills create a domain rather than stop", async () => {
    for (const name of ["open-fix", "open-iteration"]) {
      const skill = await read(`skills/${name}/SKILL.md`);

      expect(skill, name).toContain("ccgh scaffold domain");
      expect(skill, name).not.toMatch(/Never create a domain|Creating a domain is a\s+decision/);
    }
  });

  it("scaffolds an iteration inside its worktree, at a prefix read before the worktree exists", async () => {
    const skill = await read("skills/open-iteration/SKILL.md");

    expect(skill).toContain("date -u +%Y-%m-%d-%H%M");
    expect(skill).toContain("--at");
    expect(skill.indexOf("git worktree add")).toBeLessThan(
      skill.indexOf("ccgh scaffold iteration"),
    );
  });
});
