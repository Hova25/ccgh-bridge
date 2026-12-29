import { describe, expect, it } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { linkPackage } from "./host";
import { madeUpSecrets } from "./made-up-secrets";

const checkout = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(checkout, path), "utf8");

// The hook finds `bun` on the PATH, as it would in a developer's shell. Husky's wrapper sources
// `${XDG_CONFIG_HOME:-$HOME/.config}/husky/init.sh` before it reads HUSKY, so the developer's own
// init.sh would decide what these tests see: an empty configuration directory of their own.
const environment = {
  ...process.env,
  PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`,
  HUSKY: "",
  XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), "ccgh-husky-config-")),
};

const repository = async () => {
  const root = mkdtempSync(join(tmpdir(), "ccgh-husky-"));
  const git = (...args: string[]) =>
    spawnSync("git", args, { cwd: root, encoding: "utf8", env: environment });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };

  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  await linkPackage({ home: root, name: "@biomejs/biome" });
  await linkPackage({ home: root, name: "secretlint" });
  // A junction needs no privilege on Windows; elsewhere the type is ignored.
  symlinkSync(
    join(checkout, "node_modules", "husky"),
    join(root, "node_modules", "husky"),
    "junction",
  );

  for (const path of [
    "biome.json",
    ".secretlintrc.json",
    ".husky/pre-commit",
    "hooks/git/batches.ts",
    "hooks/git/check-staged.ts",
    "scripts/secrets.ts",
    "src/refused-program.ts",
  ]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(checkout, path), join(root, path));
  }

  write(".gitignore", "node_modules/\n");
  execFileSync(process.execPath, [join(root, "node_modules", "husky", "bin.js")], {
    cwd: root,
    env: environment,
  });

  return { root, git, write };
};

describe("the git hooks this repository installs", () => {
  it("are installed by bun install, through Husky", () => {
    const manifest = JSON.parse(read("package.json"));

    expect(manifest.devDependencies.husky).toBe("^9.1.7");
    expect(manifest.scripts.prepare).toBe("bun node_modules/husky/bin.js");
    expect(read(".husky/pre-commit")).toBe("bun hooks/git/check-staged.ts\n");
    expect(read(".husky/pre-push")).toBe("bun run verify\n");
  });

  it("refuse a commit whose staged content Biome refuses, and let a clean one through", async () => {
    const { git, write } = await repository();

    write("b.ts", "export const b   =  2\n");
    git("add", ".");

    const refused = git("commit", "-q", "-m", "bad");

    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain("husky - pre-commit script failed");

    write("b.ts", "export const b = 2;\n");
    git("add", ".");

    expect(git("commit", "-q", "-m", "good").status).toBe(0);
  });

  it("refuse a commit that holds a secret", async () => {
    const { git, write } = await repository();

    write("notes.md", `token: ${madeUpSecrets()["an npm token"]}\n`);
    git("add", ".");

    const refused = git("commit", "-q", "-m", "leak");

    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain("husky - pre-commit script failed");
    expect(git("rev-parse", "--verify", "HEAD").status).not.toBe(0);
  });

  it("are skipped when HUSKY is 0, which is why the Claude hooks refuse it", async () => {
    const { root, write } = await repository();

    write("b.ts", "export const b   =  2\n");
    execFileSync("git", ["add", "."], { cwd: root });

    const skipped = spawnSync("git", ["commit", "-q", "-m", "bad"], {
      cwd: root,
      env: { ...environment, HUSKY: "0" },
    });

    expect(skipped.status).toBe(0);
  });

  // From a worktree, git exports GIT_DIR and GIT_INDEX_FILE to its hooks, and the pre-push hook
  // runs this suite: a test that inherited them would init, configure and commit into the
  // repository being pushed instead of its scratch one.
  it("leave the repository that runs them alone, whatever GIT_ variables they inherit", async () => {
    const { root, git } = await repository();

    git("config", "user.name", "someone else");

    const configuration = () => readFileSync(join(root, ".git", "config"), "utf8");
    const before = configuration();

    const run = spawnSync(
      process.execPath,
      ["test", "hooks/git/check-staged.test.ts", "-t", "nothing is staged"],
      {
        cwd: checkout,
        encoding: "utf8",
        env: {
          ...environment,
          GIT_DIR: join(root, ".git"),
          GIT_INDEX_FILE: join(root, ".git", "index"),
          GIT_WORK_TREE: root,
        },
      },
    );

    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    expect(configuration()).toBe(before);
    expect(git("rev-list", "--all").stdout).toBe("");
  });
});
