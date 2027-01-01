import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { load } from "js-yaml";
import { linkPackage, verdict } from "../../tests/host";
import { spawnSync } from "../../tests/processes";
import { faultsOf } from "../commit-message";
import { judgesCommits } from "../commits-step";
import { type Run, shellRun } from "../default-branch";
import { callsSetupAction } from "../setup-action";
import { run } from "./init";

// No test asks GitHub anything: the doctor init runs is replaced by one that reports nothing, and
// gh, which init asks when a clone does not name its default branch, by an answer given here.
const quiet = () => "";

const withGitHub =
  (answer: () => string): Run =>
  (input) =>
    input.command === "gh" ? answer() : shellRun(input);

const signedOut = withGitHub(() => {
  throw new Error("To get started with GitHub CLI, please run: gh auth login");
});

let root = "";

const workflows = join(".github", "workflows");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-init-"));
  await mkdir(join(root, ".git"));
  await mkdir(join(root, "docs", "ccgh-bridge"), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("ccgh init", () => {
  it("writes the five workflows", async () => {
    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(0);

    expect((await readdir(join(root, workflows))).sort()).toEqual([
      "ccgh-fixes.yml",
      "ccgh-push.yml",
      "ccgh-reconcile.yml",
      "ccgh-sync.yml",
      "ccgh-validate.yml",
    ]);
  });

  it("points them at the reference it was given, and remembers it", async () => {
    await run({ diagnose: quiet, argv: ["--from", "Hova25/ccgh-bridge@main"], cwd: root });

    const written = await readFile(join(root, workflows, "ccgh-push.yml"), "utf8");

    expect(written).toContain("uses: Hova25/ccgh-bridge@main");
    expect(JSON.parse(await readFile(join(root, "ccgh.json"), "utf8")).action).toBe(
      "Hova25/ccgh-bridge@main",
    );
  });

  it("defaults to the published reference", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, workflows, "ccgh-push.yml"), "utf8")).toContain(
      "uses: Hova25/ccgh-bridge@v1",
    );
  });

  it("is re-runnable, rewriting what it wrote", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(0);
  });

  it("refuses a file it did not write, names it, and writes the rest", async () => {
    await mkdir(join(root, workflows), { recursive: true });
    await writeFile(join(root, workflows, "ccgh-push.yml"), "name: mine\n", "utf8");

    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(1);
    expect(await readFile(join(root, workflows, "ccgh-push.yml"), "utf8")).toBe("name: mine\n");
    expect(await readdir(join(root, workflows))).toContain("ccgh-sync.yml");
  });

  it("marks every file it owns, because ownership is what makes re-running safe", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });

    for (const name of await readdir(join(root, workflows))) {
      const written = await readFile(join(root, workflows, name), "utf8");

      expect(written.startsWith("# written by ccgh init"), name).toBe(true);
    }
  });

  it("writes no pages workflow for a repository that has not said where it publishes", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readdir(join(root, workflows))).not.toContain("ccgh-pages.yml");
  });

  it("writes one when it has", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "site": "https://x.github.io/repo" }', "utf8");

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readdir(join(root, workflows))).toContain("ccgh-pages.yml");
  });

  it("removes it again when the key goes away, rather than leaving a job that can only fail", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "site": "https://x.github.io/repo" }', "utf8");
    await run({ diagnose: quiet, argv: [], cwd: root });

    await writeFile(join(root, "ccgh.json"), "{}", "utf8");
    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readdir(join(root, workflows))).not.toContain("ccgh-pages.yml");
  });

  it("leaves a pages workflow it did not write, even when the key is gone", async () => {
    await mkdir(join(root, workflows), { recursive: true });
    await writeFile(join(root, workflows, "ccgh-pages.yml"), "name: mine\n", "utf8");

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, workflows, "ccgh-pages.yml"), "utf8")).toBe("name: mine\n");
  });

  it("makes the sync fire on a merge as well as on the issue it closed", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });

    const sync = await readFile(join(root, workflows, "ccgh-sync.yml"), "utf8");

    expect(sync).toMatch(/push:\s*\n\s*branches: \[main\]/);
  });

  it("leaves ccgh.json alone when it has nothing to change there", async () => {
    const formatted =
      '{ "check": ["bun run lint"], "language": { "refuse": [] }, "action": "Hova25/ccgh-bridge@v1" }\n';
    await writeFile(join(root, "ccgh.json"), formatted, "utf8");

    await run({ diagnose: quiet, argv: [], cwd: root });

    // Rewriting a file it did not change reformats it, and a repository whose formatter
    // disagrees then fails its own lint for no reason.
    expect(await readFile(join(root, "ccgh.json"), "utf8")).toBe(formatted);
  });

  it("writes an empty refused language when ccgh.json names none", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(JSON.parse(await readFile(join(root, "ccgh.json"), "utf8")).language).toEqual({
      refuse: [],
    });
  });

  it("keeps the refused language a repository chose", async () => {
    await writeFile(
      join(root, "ccgh.json"),
      '{ "language": { "refuse": ["dies", "ist"] } }',
      "utf8",
    );

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(JSON.parse(await readFile(join(root, "ccgh.json"), "utf8")).language).toEqual({
      refuse: ["dies", "ist"],
    });
  });
});

describe("ccgh init and a shortened commit", () => {
  const full = "e87519ad8dc85c7e8a8cf51e22c958eaa72280d5";
  const short = "Hova25/ccgh-bridge@e87519a";
  // GitHub, as `gh api` answers for one repository: a path nobody described is a 404.
  const github =
    (answers: Record<string, string>): Run =>
    (input) => {
      if (input.command !== "gh") return shellRun(input);

      const answer = answers[(input.args[1] ?? "").replace("repos/Hova25/ccgh-bridge/", "")];

      if (answer === undefined) throw new Error("HTTP 404");

      return answer;
    };
  const attempt = async ({ argv, shell }: { argv: string[]; shell: Run }) => {
    const said: string[] = [];
    const spy = spyOn(process.stderr, "write").mockImplementation((text) => {
      said.push(String(text));

      return true;
    });

    try {
      return { code: await run({ diagnose: quiet, argv, cwd: root, shell }), said: said.join("") };
    } finally {
      spy.mockRestore();
    }
  };

  it("is refused before anything is written, with the full one GitHub gives", async () => {
    const { code, said } = await attempt({
      argv: ["--from", short],
      shell: github({ "commits/e87519a": full }),
    });

    expect(code).toBe(1);
    expect(said).toBe(
      `refusing to write anything: ${short} names a shortened commit, which GitHub Actions refuses; run ccgh init --from Hova25/ccgh-bridge@${full}\n`,
    );
    expect(existsSync(join(root, "ccgh.json"))).toBe(false);
    expect(existsSync(join(root, ".github"))).toBe(false);
  });

  it("asks for the 40 characters when GitHub does not give them", async () => {
    const { code, said } = await attempt({ argv: ["--from", short], shell: signedOut });

    expect(code).toBe(1);
    expect(said).toContain("looks like a shortened commit");
    expect(said).toContain("run ccgh init --from Hova25/ccgh-bridge@<its 40 characters>");
    expect(existsSync(join(root, "ccgh.json"))).toBe(false);
  });

  it("is refused when ccgh.json already holds it", async () => {
    const settings = JSON.stringify({ action: short });

    await writeFile(join(root, "ccgh.json"), settings, "utf8");

    const { code } = await attempt({ argv: [], shell: github({ "commits/e87519a": full }) });

    expect(code).toBe(1);
    expect(await readFile(join(root, "ccgh.json"), "utf8")).toBe(settings);
    expect(existsSync(join(root, ".github"))).toBe(false);
  });

  it("is replaced when --from gives a sound reference", async () => {
    await writeFile(join(root, "ccgh.json"), JSON.stringify({ action: short }), "utf8");

    const { code } = await attempt({
      argv: ["--from", `Hova25/ccgh-bridge@${full}`],
      shell: signedOut,
    });

    expect(code).toBe(0);
    expect(JSON.parse(await readFile(join(root, "ccgh.json"), "utf8")).action).toBe(
      `Hova25/ccgh-bridge@${full}`,
    );
  });

  it("is not seen in a tag or a branch, even one named like a commit", async () => {
    const accepted: Array<{ ref: string; shell: Run }> = [
      { ref: "v1", shell: signedOut },
      { ref: "main", shell: signedOut },
      { ref: "feature", shell: signedOut },
      { ref: "20261230", shell: github({ "git/ref/tags/20261230": "refs/tags/20261230" }) },
      { ref: "decade5", shell: github({ "git/ref/heads/decade5": "refs/heads/decade5" }) },
    ];

    for (const { ref, shell } of accepted) {
      const { code } = await attempt({ argv: ["--from", `Hova25/ccgh-bridge@${ref}`], shell });

      expect({ ref, code }).toEqual({ ref, code: 0 });
    }
  });
});

describe("ccgh init and the doctor", () => {
  const capture = async (action: () => Promise<number>) => {
    let printed = "";
    const write = process.stdout.write;

    process.stdout.write = ((chunk: string) => {
      printed += chunk;
      return true;
    }) as typeof process.stdout.write;

    try {
      return { code: await action(), printed };
    } finally {
      process.stdout.write = write;
    }
  };

  it("prints the doctor's report when it is done, and keeps its own exit code", async () => {
    const { code, printed } = await capture(() =>
      run({ argv: [], cwd: root, diagnose: () => "fix   something\n" }),
    );

    expect(code).toBe(0);
    expect(printed).toContain("\nDoctor:\nfix   something\n");
  });

  it("skips the doctor when asked", async () => {
    let asked = false;

    await capture(() =>
      run({
        argv: ["--no-doctor"],
        cwd: root,
        diagnose: () => {
          asked = true;
          return "";
        },
      }),
    );

    expect(asked).toBe(false);
  });

  it("does not run the doctor when init itself failed", async () => {
    await writeFile(join(root, "ccgh.json"), "{ nope", "utf8");

    let asked = false;

    await capture(() =>
      run({
        argv: [],
        cwd: root,
        diagnose: () => {
          asked = true;
          return "";
        },
      }).catch(() => 1),
    );

    expect(asked).toBe(false);
  });
});

describe("ccgh init and the base branch", () => {
  it("refuses, writing nothing, a base that is not a plain branch name", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "base": "main]" }\n', "utf8");

    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(1);
    expect(existsSync(join(root, workflows))).toBe(false);
  });

  it("writes the base ccgh.json names into every workflow and into CLAUDE.md", async () => {
    await writeFile(
      join(root, "ccgh.json"),
      '{ "base": "trunk", "site": "https://x.github.io/r" }\n',
      "utf8",
    );

    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(0);

    for (const name of await readdir(join(root, workflows))) {
      const written = await readFile(join(root, workflows, name), "utf8");

      expect(written, name).not.toMatch(/\bmain\b/);
      expect(written, name).not.toContain("__BASE__");
    }

    const instructions = await readFile(join(root, "CLAUDE.md"), "utf8");

    expect(instructions).not.toContain("`main`");
    expect(instructions).toContain("Never commit directly to `trunk`");
  });

  it("adds no base on a re-run, so a repository adopted before the key is left as it was", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(JSON.parse(await readFile(join(root, "ccgh.json"), "utf8")).base).toBeUndefined();
    expect(await readFile(join(root, workflows, "ccgh-validate.yml"), "utf8")).toContain(
      "branches: [main]",
    );
  });
});

describe("ccgh init and CLAUDE.md", () => {
  const instructions = () => readFile(join(root, "CLAUDE.md"), "utf8");

  it("creates it when there is none, holding only its own block", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });

    const written = await instructions();

    expect(written.startsWith("<!-- ccgh:begin")).toBe(true);
    expect(written.trimEnd().endsWith("<!-- ccgh:end -->")).toBe(true);
    expect(written).toContain("/ccgh:open-fix <domain>/<slug>");
  });

  it("names the content directory the repository configured", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "content": "handbook" }', "utf8");
    await mkdir(join(root, "handbook"));

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await instructions()).toContain("`handbook/`");
  });

  it("appends its block to one it did not write, leaving what was there untouched", async () => {
    const own = "# Mine\n\nMy own rules.\n";
    await writeFile(join(root, "CLAUDE.md"), own, "utf8");

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect((await instructions()).startsWith(`${own}\n<!-- ccgh:begin`)).toBe(true);
  });

  it("replaces only its block when re-run, keeping what surrounds it", async () => {
    await writeFile(join(root, "CLAUDE.md"), "# Mine\n", "utf8");
    await run({ diagnose: quiet, argv: [], cwd: root });

    const stale = (await instructions()).replace("The ccgh lifecycle", "Stale heading");
    await writeFile(join(root, "CLAUDE.md"), `${stale}\n## After\n`, "utf8");

    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(0);

    const written = await instructions();

    expect(written.startsWith("# Mine\n")).toBe(true);
    expect(written.endsWith("\n## After\n")).toBe(true);
    expect(written).not.toContain("Stale heading");
    expect(written.match(/<!-- ccgh:begin/g)).toHaveLength(1);
  });

  it("refuses one whose block lost its end marker, rather than guessing where it stops", async () => {
    const broken = "# Mine\n\n<!-- ccgh:begin -->\nhalf a block\n";
    await writeFile(join(root, "CLAUDE.md"), broken, "utf8");

    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(1);
    expect(await instructions()).toBe(broken);
  });
});

describe("ccgh init and the repository's checks", () => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

  // init asks git about the action as soon as there is a check. On a repository without a commit, it
  // would start a project.
  beforeEach(async () => {
    await rm(join(root, ".git"), { recursive: true });
    git("init", "-q", "-b", "main");
    git(
      ...["-c", "user.name=t", "-c", "user.email=t@example.invalid"],
      ...["commit", "-q", "--allow-empty", "-m", "x"],
    );
  });

  const validate = async ({ files }: { files: Record<string, string> }) => {
    await writeFile(join(root, "ccgh.json"), '{ "check": ["npm run lint"] }\n', "utf8");

    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(root, name), content, "utf8");
    }

    await run({ diagnose: quiet, argv: [], cwd: root });

    return readFile(join(root, workflows, "ccgh-validate.yml"), "utf8");
  };

  it("installs with bun when the repository has a bun lockfile", async () => {
    const written = await validate({ files: { "package.json": "{}", "bun.lock": "" } });

    expect(written).toMatch(/uses: oven-sh\/setup-bun@[0-9a-f]{40} # v2/);
    expect(written).toContain("run: bun install --frozen-lockfile");
    expect(written.trimEnd().endsWith("- run: npm run lint")).toBe(true);
  });

  it("installs with pnpm, letting package.json name its version", async () => {
    const written = await validate({
      files: { "package.json": '{ "packageManager": "pnpm@10.23.0" }', "pnpm-lock.yaml": "" },
    });

    expect(written).toMatch(/uses: pnpm\/action-setup@[0-9a-f]{40} # v6/);
    expect(written).toMatch(/uses: actions\/setup-node@[0-9a-f]{40} # v7/);
    expect(written).not.toContain("version: latest");
    expect(written).toContain("cache: pnpm");
    expect(written).toContain("run: pnpm install --frozen-lockfile");
    expect(written).not.toContain("setup-bun");
  });

  it("asks pnpm/action-setup for a version when package.json names none", async () => {
    const written = await validate({ files: { "package.json": "{}", "pnpm-lock.yaml": "" } });

    expect(written).toContain("version: latest");
  });

  it("installs with Yarn 1 or with a corepack Yarn, by the presence of .yarnrc.yml", async () => {
    const classic = await validate({ files: { "package.json": "{}", "yarn.lock": "" } });

    expect(classic).toContain("cache: yarn");
    expect(classic).toContain("run: yarn install --frozen-lockfile");

    const berry = await validate({ files: { ".yarnrc.yml": "" } });

    expect(berry).toMatch(
      /run: command -v corepack \|\| npm install -g corepack@\d+\.\d+\.\d+\n\n {6}- run: corepack enable\n/,
    );
    expect(berry).toContain("run: yarn install --immutable");
    expect(berry).not.toContain("cache: yarn");
  });

  it("installs with npm ci when there is an npm lockfile, npm install when there is none", async () => {
    const locked = await validate({
      files: { "package.json": "{}", "package-lock.json": "{}", ".nvmrc": "22\n" },
    });

    expect(locked).toContain("run: npm ci");
    expect(locked).toContain("node-version-file: .nvmrc");

    await rm(join(root, "package-lock.json"));
    await rm(join(root, ".nvmrc"));

    const unlocked = await validate({ files: {} });

    expect(unlocked).toContain("run: npm install");
    expect(unlocked).toContain("node-version: lts/*");
  });

  // Since v5, setup-node caches on its own when package.json names npm, and fails when there is
  // no lockfile to key the cache on.
  it("keeps setup-node from caching on its own wherever it asks for no cache", async () => {
    const off = "          package-manager-cache: false\n";
    const npm = '{ "packageManager": "npm@11.21.3" }';

    expect(await validate({ files: { "package.json": npm } })).toContain(off);
    expect(await validate({ files: { "yarn.lock": "", ".yarnrc.yml": "" } })).toContain(off);

    await rm(join(root, "yarn.lock"));
    await rm(join(root, ".yarnrc.yml"));

    const locked = await validate({ files: { "package-lock.json": "{}" } });

    expect(locked).toContain("cache: npm\n");
    expect(locked).not.toContain("package-manager-cache");
  });

  it("keeps Husky out of every install it writes, whatever the package manager", async () => {
    const lockfiles: Array<[Record<string, string>, string]> = [
      [{ "bun.lock": "" }, "bun install --frozen-lockfile"],
      [{ "pnpm-lock.yaml": "" }, "pnpm install --frozen-lockfile"],
      [{ "yarn.lock": "" }, "yarn install --frozen-lockfile"],
      [{ "yarn.lock": "", ".yarnrc.yml": "" }, "yarn install --immutable"],
      [{ "package-lock.json": "{}" }, "npm ci"],
      [{}, "npm install"],
    ];

    for (const [files, command] of lockfiles) {
      const written = await validate({ files: { "package.json": "{}", ...files } });

      expect(written, command).toContain(`- run: ${command}\n        env:\n          HUSKY: "0"\n`);

      for (const name of Object.keys(files)) await rm(join(root, name));
    }
  });

  it("installs nothing for a repository without package.json", async () => {
    const written = await validate({ files: {} });

    expect(written).not.toContain("setup-");
    expect(written).toContain("run: npm run lint");
  });

  describe("and the action that sets them up", () => {
    const action = ".github/actions/ccgh-setup/action.yml";

    const write = async (file: string) => {
      await mkdir(dirname(join(root, file)), { recursive: true });
      await writeFile(join(root, file), "", "utf8");
    };

    it.each([action, action.replace(".yml", ".yaml")])(
      "calls %s once git tracks it, after the installs and right before the commands",
      async (file) => {
        await write(file);
        git("add", file);

        const written = await validate({ files: { "package.json": "{}", "bun.lock": "" } });
        const { steps } = (
          load(written) as { jobs: { validate: { steps: Record<string, unknown>[] } } }
        ).jobs.validate;

        expect(steps.slice(-3)).toEqual([
          { run: "bun install --frozen-lockfile", env: { HUSKY: "0" } },
          { name: "Set up what the checks need", uses: "./.github/actions/ccgh-setup" },
          { run: "npm run lint" },
        ]);
        expect(callsSetupAction({ workflow: written })).toBe(true);
      },
    );

    it("calls it in a repository without package.json too", async () => {
      await write(action);
      git("add", action);

      expect(callsSetupAction({ workflow: await validate({ files: {} }) })).toBe(true);
    });

    it("writes no step, and creates nothing, when there is no action", async () => {
      expect(await validate({ files: {} })).not.toContain("ccgh-setup");
      expect(existsSync(join(root, ".github", "actions"))).toBe(false);
    });

    // CI never sees it, and the step would fail there.
    it("writes no step for an action git does not track, and says what to run", async () => {
      const said = spyOn(process.stderr, "write").mockImplementation(() => true);

      await write(action);

      try {
        expect(await validate({ files: {} })).not.toContain("ccgh-setup");
        expect(said.mock.calls.join("")).toContain(`run git add ${action}, then ccgh init again`);
      } finally {
        said.mockRestore();
      }
    });

    it("drops the step once the action is gone", async () => {
      await write(action);
      git("add", action);
      expect(await validate({ files: {} })).toContain("ccgh-setup");

      git("rm", "-q", "-f", action);
      expect(await validate({ files: {} })).not.toContain("ccgh-setup");
    });

    // Removed from git, still on the disk, and still called: init drops the step and says why.
    it("drops the step, and says what to run, for an action git no longer tracks", async () => {
      await write(action);
      git("add", action);
      expect(await validate({ files: {} })).toContain("ccgh-setup");

      git("rm", "-q", "--cached", action);

      const said = spyOn(process.stderr, "write").mockImplementation(() => true);

      try {
        expect(await validate({ files: {} })).not.toContain("ccgh-setup");
        expect(said.mock.calls.join("")).toContain(`run git add ${action}, then ccgh init again`);
      } finally {
        said.mockRestore();
      }

      git("add", action);
      expect(await validate({ files: {} })).toContain("ccgh-setup");
    });

    // Taking the action for absent would drop the step without a word.
    it("writes nothing, and says why, when git does not answer", async () => {
      await write(action);
      git("add", action);
      await validate({ files: {} });

      const files = ["ccgh.json", "CLAUDE.md", join(workflows, "ccgh-validate.yml")];
      const settings = '{ "check": ["npm run other"], "action": "o/other@v1" }\n';

      await writeFile(join(root, "ccgh.json"), settings, "utf8");
      await rm(join(root, workflows, "ccgh-push.yml"));

      const read = () => Promise.all(files.map((file) => readFile(join(root, file), "utf8")));
      const before = await read();

      expect(before[2]).toContain("ccgh-setup");
      await rm(join(root, ".git"), { recursive: true });
      await mkdir(join(root, ".git"));

      const said = spyOn(process.stderr, "write").mockImplementation(() => true);

      try {
        expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(1);
        expect(said.mock.calls.join("")).toContain(
          "refusing to write anything: cannot tell whether git tracks .github/actions/ccgh-setup",
        );
        expect(said.mock.calls.join("")).toContain("not a git repository");
      } finally {
        said.mockRestore();
      }

      expect(await read()).toEqual(before);
      expect(existsSync(join(root, workflows, "ccgh-push.yml"))).toBe(false);
    });

    it("writes no step when there is nothing to check", async () => {
      await write(action);
      git("add", action);

      for (const settings of ["{}", '{ "check": [] }']) {
        await writeFile(join(root, "ccgh.json"), settings, "utf8");
        await run({ diagnose: quiet, argv: [], cwd: root });

        const written = await readFile(join(root, workflows, "ccgh-validate.yml"), "utf8");

        expect(written, settings).not.toContain("ccgh-setup");
      }
    });
  });

  describe("and the commits", () => {
    const written = async (settings: string) => {
      await writeFile(join(root, "ccgh.json"), settings, "utf8");
      expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(0);

      return readFile(join(root, workflows, "ccgh-validate.yml"), "utf8");
    };

    it("judges them in a step before the checks, once ccgh.json asks for it", async () => {
      const workflow = await written('{ "check": ["npm run lint"], "commits": { "ci": true } }');
      const { steps } = (
        load(workflow) as { jobs: { validate: { steps: Record<string, unknown>[] } } }
      ).jobs.validate;

      expect(steps.slice(-3).map(({ name, run: command }) => name ?? command)).toEqual([
        "Every change belongs to an iteration or a fix",
        "Every commit follows the convention",
        "npm run lint",
      ]);
      expect(steps.at(-2)).toEqual({
        name: "Every commit follows the convention",
        if: "github.event_name == 'pull_request'",
        uses: "Hova25/ccgh-bridge@v1",
        with: { command: "commits" },
      });
      expect(judgesCommits({ workflow })).toBe(true);
    });

    it("leaves them alone otherwise, and drops the step once the key is off", async () => {
      expect(judgesCommits({ workflow: await written('{ "commits": { "ci": true } }') })).toBe(
        true,
      );

      for (const settings of ["{}", '{ "commits": { "ci": false } }', '{ "commits": {} }']) {
        expect(judgesCommits({ workflow: await written(settings) }), settings).toBe(false);
      }
    });
  });

  // Prettier, EditorConfig and most linters refuse a file without a final newline, so the
  // repository adopting ccgh would fail its own checks on a file it did not write.
  it("ends every workflow with exactly one newline, checks or not", async () => {
    await validate({ files: { "package.json": "{}", "pnpm-lock.yaml": "" } });

    for (const name of await readdir(join(root, workflows))) {
      const written = await readFile(join(root, workflows, name), "utf8");

      expect(written.endsWith("\n"), name).toBe(true);
      expect(written.endsWith("\n\n"), name).toBe(false);
    }
  });
});

describe("ccgh init on a repository that has not adopted ccgh", () => {
  let base = "";
  let clone = "";

  const git = (args: string[], cwd = clone) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), "ccgh-adopt-"));
    clone = join(base, "clone");
    await mkdir(clone);
    git(["init", "-q", "-b", "main"]);
    git(["config", "user.name", "t"]);
    git(["config", "user.email", "t@t"]);
    await writeFile(join(clone, "README.md"), "# r\n", "utf8");
    git(["add", "README.md"]);
    git(["commit", "-q", "-m", "first"]);
    // A real clone has origin/HEAD naming the default branch; a test repository has no remote.
    git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
    git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  const worktrees = () =>
    existsSync(join(base, "worktrees")) ? readdirSync(join(base, "worktrees")) : [];

  it("formats the adoption's content with the formatter of the clone", async () => {
    await writeFile(
      join(clone, ".prettierrc"),
      '{ "proseWrap": "always", "printWidth": 40 }',
      "utf8",
    );
    // The linked formatter must not read as a change in progress, which adoption refuses.
    await writeFile(join(clone, ".gitignore"), "node_modules/\n", "utf8");
    git(["add", ".prettierrc", ".gitignore"]);
    git(["commit", "-q", "-m", "prettier"]);
    git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
    await linkPackage({ home: clone, name: "prettier" });

    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(0);

    const [worktree] = worktrees();

    expect(
      verdict({
        root: join(base, "worktrees", worktree as string),
        formatter: "prettier",
        files: ["docs"],
      }),
    ).toBe("");
  });

  it("commits the adoption on its own branch and worktree, leaving the clone clean on main", async () => {
    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(0);

    const [worktree = ""] = worktrees();

    expect(worktree).toMatch(/^ccgh-\d{4}-\d{2}-\d{2}-\d{4}-adopt-ccgh$/);
    expect(git(["status", "--porcelain"])).toBe("");
    expect(git(["rev-parse", "--abbrev-ref", "HEAD"])).toBe("main");

    const inside = join(base, "worktrees", worktree);
    const committed = git(["show", "--name-only", "--format=%s", "HEAD"], inside).split("\n");
    const message = git(["log", "-1", "--format=%B"], inside);

    expect(committed[0]).toBe("chore(ccgh): adopt ccgh");
    expect(
      faultsOf({
        message,
        content: "docs/ccgh-bridge",
        changed: null,
        exists: (file) => existsSync(join(inside, file)),
      }),
    ).toEqual([]);
    expect(committed).toContain(".github/workflows/ccgh-validate.yml");
    expect(committed).toContain("ccgh.json");
    expect(committed).toContain("CLAUDE.md");
    expect(committed).toContain("docs/ccgh-bridge/ccgh/index.md");
    expect(git(["rev-parse", "--abbrev-ref", "HEAD"], inside)).toBe(`ccgh/${worktree.slice(5)}`);
    expect(git(["status", "--porcelain"], inside)).toBe("");
  });

  it("refuses a clone with changes in progress, and writes nothing", async () => {
    await writeFile(join(clone, "wip.txt"), "x", "utf8");

    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(1);
    expect(worktrees()).toEqual([]);
  });

  it("refuses a clone that is not on its base", async () => {
    git(["switch", "-q", "-c", "elsewhere"]);

    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(1);
    expect(worktrees()).toEqual([]);
  });

  it("has the doctor examine the adoption worktree, where the files it wrote are", async () => {
    const seen: string[] = [];

    await run({
      argv: [],
      cwd: clone,
      diagnose: ({ cwd }) => {
        seen.push(cwd);
        return "";
      },
    });

    expect(seen).toEqual([join(base, "worktrees", worktrees()[0] ?? "")]);
  });

  it("records the branch it adopted from as base", async () => {
    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(0);

    const inside = join(base, "worktrees", worktrees()[0] ?? "");

    expect(JSON.parse(await readFile(join(inside, "ccgh.json"), "utf8")).base).toBe("main");
  });

  it("adopts a repository whose default branch is not main, and writes that branch everywhere", async () => {
    git(["branch", "-m", "main", "trunk"]);
    git(["update-ref", "refs/remotes/origin/trunk", "HEAD"]);
    git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk"]);

    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(0);

    const inside = join(base, "worktrees", worktrees()[0] ?? "");
    const read = (file: string) => readFile(join(inside, file), "utf8");

    expect(JSON.parse(await read("ccgh.json")).base).toBe("trunk");
    expect(await read(".github/workflows/ccgh-validate.yml")).toContain("branches: [trunk]");
    expect(await read(".github/workflows/ccgh-sync.yml")).toContain("branches: [trunk]");
    expect(await read(".github/workflows/ccgh-push.yml")).toContain("[trunk, fix/**]");
    expect(await read("CLAUDE.md")).toContain("Never commit directly to `trunk`");
    expect(git(["rev-parse", "--abbrev-ref", "HEAD"])).toBe("trunk");
    expect(git(["merge-base", "--is-ancestor", "trunk", "HEAD"], inside)).toBe("");
  });

  it("refuses, writing nothing, when it cannot tell the default branch", async () => {
    git(["symbolic-ref", "--delete", "refs/remotes/origin/HEAD"]);

    expect(await run({ diagnose: quiet, shell: signedOut, argv: [], cwd: clone })).toBe(1);
    expect(worktrees()).toEqual([]);
  });

  it("adopts from the branch GitHub names when the clone does not name one", async () => {
    git(["symbolic-ref", "--delete", "refs/remotes/origin/HEAD"]);

    const shell = withGitHub(() => "main");

    expect(await run({ diagnose: quiet, shell, argv: [], cwd: clone })).toBe(0);
    expect(worktrees()).toHaveLength(1);
  });

  it("takes the base ccgh.json already names over what it would detect", async () => {
    git(["branch", "-m", "main", "develop"]);
    await writeFile(join(clone, "ccgh.json"), '{ "base": "develop" }\n', "utf8");
    git(["add", "ccgh.json"]);
    git(["commit", "-q", "-m", "name the base"]);

    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(0);

    const inside = join(base, "worktrees", worktrees()[0] ?? "");

    expect(JSON.parse(await readFile(join(inside, "ccgh.json"), "utf8")).base).toBe("develop");
    expect(git(["merge-base", "--is-ancestor", "develop", "HEAD"], inside)).toBe("");
  });

  it("refuses a base in ccgh.json that is not a plain branch name, writing nothing", async () => {
    await writeFile(join(clone, "ccgh.json"), '{ "base": "main; rm -rf ." }\n', "utf8");
    git(["add", "ccgh.json"]);
    git(["commit", "-q", "-m", "name the base"]);

    const child = spawnSync(["bun", join(import.meta.dir, "..", "..", "bin", "ccgh"), "init"], {
      cwd: clone,
    });

    expect(child.exitCode).toBe(1);
    expect(child.stderr.toString()).toContain("is not a plain branch name");
    expect(worktrees()).toEqual([]);
  });

  it("prepares a repository with no commit and no remote instead of adopting it", async () => {
    const empty = join(base, "empty");

    await mkdir(empty);
    git(["init", "-q", "-b", "main"], empty);

    expect(await run({ diagnose: quiet, shell: signedOut, argv: [], cwd: empty })).toBe(0);
    expect(worktrees()).toEqual([]);
    expect(git(["ls-files"], empty)).toContain("ccgh.json");
    expect(git(["rev-list", "--all"], empty)).toBe("");
  });

  it("says to switch when the branch checked out has no commit and another has", async () => {
    git(["switch", "-q", "--orphan", "other"]);

    const said = spyOn(process.stderr, "write").mockImplementation(() => true);

    try {
      expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(1);
      expect(said.mock.calls.join("")).toContain("run git switch main first");
    } finally {
      said.mockRestore();
    }

    expect(worktrees()).toEqual([]);
  });

  it("removes the worktree and the branch when the commit fails", async () => {
    // A hook that refuses every commit, which the worktree shares with the clone.
    await writeFile(join(clone, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n", {
      mode: 0o755,
    });

    expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(1);
    expect(worktrees()).toEqual([]);
    expect(git(["branch", "--list", "ccgh/*"])).toBe("");
    expect(git(["worktree", "list"]).split("\n")).toHaveLength(1);
  });

  const hook = ({ name, body }: { name: string; body: string }) =>
    writeFile(join(clone, ".git", "hooks", name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });

  const abandoned = async (): Promise<string> => {
    const said = spyOn(process.stderr, "write").mockImplementation(() => true);

    try {
      expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(1);

      return said.mock.calls.map(([text]) => String(text)).join("");
    } finally {
      said.mockRestore();
    }
  };

  const nothingIsLeft = () => {
    // The directory of worktrees goes too when this run made it.
    expect(existsSync(join(dirname(clone), "worktrees"))).toBe(false);
    expect(git(["branch", "--list", "ccgh/*"])).toBe("");
    expect(git(["worktree", "list"]).split("\n")).toHaveLength(1);
    expect(git(["status", "--porcelain"])).toBe("");
  };

  // git runs post-checkout once the worktree and its branch exist, and exits with its status.
  it("leaves nothing when making the worktree itself fails", async () => {
    await hook({ name: "post-checkout", body: "echo no checkout today >&2; exit 1" });

    expect(await abandoned()).toMatch(/adoption abandoned: [\s\S]*no checkout today/);
    nothingIsLeft();
  });

  // `git worktree remove --force` refuses a locked worktree, as it fails on a path it cannot open.
  it("leaves nothing when git refuses to remove the worktree", async () => {
    await hook({ name: "pre-commit", body: 'git worktree lock "$(pwd)"; exit 1' });

    expect(await abandoned()).toContain("adoption abandoned");
    nothingIsLeft();
  });

  // git keeps a branch another worktree has checked out, whatever is asked of it.
  it("names what it could not remove", async () => {
    await hook({
      name: "pre-commit",
      body: [
        "branch=$(git rev-parse --abbrev-ref HEAD)",
        "unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE",
        'git worktree add -q --force ../elsewhere "$branch"',
        "exit 1",
      ].join("\n"),
    });

    expect(await abandoned()).toMatch(/could not remove the branch ccgh\/\S+; remove it by hand/);
    expect(worktrees()).toEqual(["elsewhere"]);
  });

  it("keeps the worktrees that were there before", async () => {
    await mkdir(join(base, "worktrees", "someone-else"), { recursive: true });
    await hook({ name: "pre-commit", body: "exit 1" });
    await abandoned();

    expect(worktrees()).toEqual(["someone-else"]);
  });

  // git on Windows, then the system call itself on macOS and Linux.
  it.each(["error: open(x): Filename too long", "ENAMETOOLONG: name too long, mkdir x"])(
    "says that the path is too long, and what to do, on: %s",
    async (answer) => {
      await hook({ name: "pre-commit", body: `echo '${answer}' >&2; exit 1` });

      const said = await abandoned();

      expect(said).toContain("the path is too long");
      expect(said).toContain(join(base, "worktrees"));
      expect(said).toMatch(/move the clone/i);
      nothingIsLeft();
    },
  );

  // Moves the clone so that its directory's path has that many characters, one more at worst: no
  // name in it may pass 255. The real path, because macOS keeps its temporary files behind a link.
  const moveCloneUnder = async (length: number): Promise<void> => {
    let deep = realpathSync(base);

    while (deep.length < length) {
      deep = join(deep, "d".repeat(Math.max(1, Math.min(200, length - deep.length - 1))));
    }

    await mkdir(deep, { recursive: true });
    await rename(clone, join(deep, "clone"));
    clone = join(deep, "clone");
  };

  // Only git for Windows stops at 260 characters, so only there can these failures be made.
  // Each depth is where git gives up differently: on a file it adds, without a word but a warning
  // on a whole directory it skips, and on its own directory, which core.longpaths does not cure.
  for (const { gives, depth, cured } of [
    { gives: "refuses a file", depth: 145, cured: true },
    { gives: "skips a directory and succeeds", depth: 165, cured: true },
    { gives: "refuses its own directory", depth: 180, cured: false },
  ]) {
    it.skipIf(process.platform !== "win32")(
      `leaves nothing of an adoption whose path is too long, when git ${gives}`,
      async () => {
        await moveCloneUnder(depth);

        const said = await abandoned();

        expect(said).toContain("the path is too long");
        expect(said.includes("git config core.longpaths true")).toBe(cured);
        nothingIsLeft();

        if (!cured) return;

        // The advice has to work, or the message only moves the dead end.
        git(["config", "core.longpaths", "true"]);
        expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(0);
      },
      20_000,
    );
  }

  // The other systems stop at a length of their own. `room` is what the clone's path leaves of it.
  const longest = process.platform === "darwin" ? 1024 : 4096;
  const moveCloneLeaving = (room: number) => moveCloneUnder(longest - room - "/clone".length);

  it.skipIf(process.platform === "win32")(
    "adopts a repository whose path is as long as the adoption's files allow",
    async () => {
      await moveCloneLeaving(135);

      expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(0);
      expect(
        git([
          "ls-tree",
          "-r",
          "--name-only",
          git(["branch", "--list", "ccgh/*", "--format=%(refname)"]),
        ]),
      ).toContain("/tasks/01-configure-the-checks.md");
    },
    20_000,
  );

  it.skipIf(process.platform === "win32")(
    "does not blame the length when the path is long but fits",
    async () => {
      await hook({ name: "pre-commit", body: "echo no commit today >&2; exit 1" });
      await moveCloneLeaving(135);

      const said = await abandoned();

      expect(said).toContain("no commit today");
      expect(said).not.toContain("the path is too long");
      nothingIsLeft();
    },
    20_000,
  );

  for (const { gives, room } of [
    { gives: "a file does not fit", room: 115 },
    { gives: "git's own directory does not fit", room: 65 },
    // Linux only: git cuts its message at 4096 bytes, before the words that give the reason.
    { gives: "the path leaves git no room to say why", room: 48 },
  ]) {
    it.skipIf(process.platform === "win32")(
      `leaves nothing of an adoption whose path is too long, when ${gives}`,
      async () => {
        await moveCloneLeaving(room);

        const said = await abandoned();

        expect(said).toContain("the path is too long");
        expect(said).toMatch(/move the clone/i);
        expect(said).not.toContain("core.longpaths");
        nothingIsLeft();
      },
      20_000,
    );
  }

  // A .gitignore is the way to have git skip content on every system.
  it("refuses to call done an adoption whose content git did not record", async () => {
    await writeFile(join(clone, ".gitignore"), "iterations/\n", "utf8");
    git(["add", ".gitignore"]);
    git(["commit", "-q", "-m", "ignore"]);
    git(["update-ref", "refs/remotes/origin/main", "HEAD"]);

    expect(await abandoned()).toMatch(/git did not record .*spec\.md/);
    nothingIsLeft();
  });
});

describe("the validation workflow template", () => {
  const template = async (): Promise<string> =>
    readFile(join(import.meta.dir, "..", "workflows", "ccgh-validate.yml"), "utf8");

  it("reads the repository and writes nothing", async () => {
    const workflow = load(await template()) as {
      permissions: unknown;
      jobs: { validate: { permissions: unknown } };
    };

    expect(workflow.permissions).toEqual({});
    expect(workflow.jobs.validate.permissions).toEqual({ contents: "read" });
  });

  it("passes no pull request data through a command line", async () => {
    const body = await template();

    expect(body).toMatch(/command: require-a-home\n/);
    expect(body).not.toContain("steps.changed");
    expect(body).not.toContain("git diff");
  });
});

describe("the workflow templates", () => {
  beforeEach(async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });
  });

  const workflow = async (name: string) => readFile(join(root, workflows, name), "utf8");

  it("quote nothing that reads the same without quotes", async () => {
    expect(await workflow("ccgh-push.yml")).toContain("branches-ignore: [main, fix/**]");
    expect(await workflow("ccgh-reconcile.yml")).toContain("- cron: 17 6 * * *");
  });

  it("still mean what they meant quoted", async () => {
    const push = load(await workflow("ccgh-push.yml")) as {
      on: { push: { "branches-ignore": string[] } };
    };
    const reconcile = load(await workflow("ccgh-reconcile.yml")) as {
      on: { schedule: Array<{ cron: string }> };
    };

    expect(push.on.push["branches-ignore"]).toEqual(["main", "fix/**"]);
    expect(reconcile.on.schedule[0]?.cron).toBe("17 6 * * *");
  });
});

describe("ccgh init and the host's formatter", () => {
  // Narrow enough that Prettier rewraps nearly every line ccgh writes, so that an unformatted
  // file cannot pass by accident.
  const narrow = JSON.stringify({ proseWrap: "always", printWidth: 40, singleQuote: true });
  const written = [".github/workflows", "ccgh.json", "CLAUDE.md"];

  const snapshot = async (): Promise<Record<string, string>> => {
    const files = [
      ...(await readdir(join(root, workflows))).map((name) => join(workflows, name)),
      "ccgh.json",
      "CLAUDE.md",
    ];

    return Object.fromEntries(
      await Promise.all(
        files.map(async (file) => [file, await readFile(join(root, file), "utf8")]),
      ),
    );
  };

  const stderrOf = async (action: () => Promise<unknown>): Promise<string> => {
    const original = process.stderr.write.bind(process.stderr);
    let printed = "";

    process.stderr.write = ((chunk: string) => {
      printed += chunk;

      return true;
    }) as typeof process.stderr.write;

    try {
      await action();
    } finally {
      process.stderr.write = original;
    }

    return printed;
  };

  it("writes what the host's Prettier accepts", async () => {
    await writeFile(join(root, ".prettierrc"), narrow, "utf8");
    await linkPackage({ home: root, name: "prettier" });

    expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(0);
    expect(verdict({ root, formatter: "prettier", files: written })).toBe("");
  });

  it("writes ccgh.json in Biome's tabs when Biome is configured", async () => {
    await writeFile(join(root, "biome.json"), "{}", "utf8");
    await linkPackage({ home: root, name: "@biomejs/biome" });

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, "ccgh.json"), "utf8")).toStartWith('{\n\t"action"');
    expect(verdict({ root, formatter: "@biomejs/biome", files: ["ccgh.json"] })).toBe("");
  });

  it("indents ccgh.json as the host says even when no formatter can run", async () => {
    await writeFile(join(root, ".editorconfig"), "[*]\nindent_style = tab\n", "utf8");

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, "ccgh.json"), "utf8")).toStartWith('{\n\t"action"');
  });

  it("changes no byte when it runs again", async () => {
    await writeFile(join(root, ".prettierrc"), narrow, "utf8");
    await linkPackage({ home: root, name: "prettier" });
    await run({ diagnose: quiet, argv: [], cwd: root });

    const first = await snapshot();

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await snapshot()).toEqual(first);
  });

  it("formats its block of CLAUDE.md and never the rest of the file", async () => {
    const mine =
      "# Mine\n\n*   kept exactly as I wrote it, however long this line happens to be\n\n";

    await writeFile(join(root, "CLAUDE.md"), mine, "utf8");
    await writeFile(join(root, ".prettierrc"), narrow, "utf8");
    await linkPackage({ home: root, name: "prettier" });

    await run({ diagnose: quiet, argv: [], cwd: root });

    const instructions = await readFile(join(root, "CLAUDE.md"), "utf8");
    const block = instructions.slice(mine.length).trimStart();

    expect(instructions.startsWith(mine)).toBe(true);
    // The block alone must be what the host's Prettier makes of it: long lines may remain where
    // Prettier keeps them, such as the begin marker and inline code it never breaks.
    await writeFile(join(root, "block.md"), block, "utf8");
    expect(verdict({ root, formatter: "prettier", files: ["block.md"] })).toBe("");
  });

  it("writes CLAUDE.md whole in the line endings the host's Prettier asks for", async () => {
    await writeFile(join(root, ".prettierrc"), '{ "endOfLine": "crlf" }', "utf8");
    await linkPackage({ home: root, name: "prettier" });

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(verdict({ root, formatter: "prettier", files: ["CLAUDE.md"] })).toBe("");
  });

  it("writes its block in the line endings of an existing CLAUDE.md, and only once", async () => {
    const mine = "# Mine\r\n\r\nText.\r\n";

    await writeFile(join(root, "CLAUDE.md"), mine, "utf8");
    await writeFile(join(root, ".prettierrc"), '{ "endOfLine": "auto" }', "utf8");
    await linkPackage({ home: root, name: "prettier" });

    await run({ diagnose: quiet, argv: [], cwd: root });

    const instructions = await readFile(join(root, "CLAUDE.md"), "utf8");

    expect(instructions.startsWith(mine)).toBe(true);
    expect(instructions).not.toMatch(/[^\r]\n/);
    expect(verdict({ root, formatter: "prettier", files: ["CLAUDE.md"] })).toBe("");

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe(instructions);
  });

  it("reindents once a ccgh.json an older init wrote in two spaces", async () => {
    await run({ diagnose: quiet, argv: [], cwd: root });
    await writeFile(join(root, ".editorconfig"), "[*]\nindent_style = tab\n", "utf8");

    await run({ diagnose: quiet, argv: [], cwd: root });

    const reindented = await readFile(join(root, "ccgh.json"), "utf8");

    expect(reindented).toStartWith('{\n\t"action"');

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(await readFile(join(root, "ccgh.json"), "utf8")).toBe(reindented);
  });

  it("says once that a configured formatter is not installed, and still writes", async () => {
    await writeFile(join(root, ".prettierrc"), "{}", "utf8");

    const printed = await stderrOf(() => run({ diagnose: quiet, argv: [], cwd: root }));

    expect(printed.match(/prettier configured but not installed/g)?.length).toBe(1);
    expect(existsSync(join(root, workflows, "ccgh-push.yml"))).toBe(true);
  });

  it("formats nothing when ccgh.json turns formatting off", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "format": false }\n', "utf8");
    await writeFile(join(root, ".prettierrc"), narrow, "utf8");
    await linkPackage({ home: root, name: "prettier" });

    await run({ diagnose: quiet, argv: [], cwd: root });

    expect(verdict({ root, formatter: "prettier", files: written })).not.toBe("");
  });
});
