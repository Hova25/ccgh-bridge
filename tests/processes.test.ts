import { describe, expect, it } from "bun:test";
import { execFileSync, spawnSync as nodeSpawnSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "./processes";

const root = fileURLToPath(new URL("..", import.meta.url));

const gitVariables =
  "console.log(JSON.stringify(Object.keys(process.env).filter((name) => name.startsWith('GIT_')).sort()))";

describe("a process a test starts", () => {
  it("receives no git variable but the preload's own configuration", () => {
    const child = spawnSync(["bun", "-e", gitVariables]);

    expect(JSON.parse(child.stdout.toString())).toEqual(["GIT_CONFIG_GLOBAL"]);
  });

  it("receives none either from an environment the test passes itself", () => {
    const child = spawnSync(["bun", "-e", gitVariables], {
      env: { ...process.env, GIT_DIR: "elsewhere", GIT_INDEX_FILE: "elsewhere" },
    });

    expect(JSON.parse(child.stdout.toString())).toEqual(["GIT_CONFIG_GLOBAL"]);
  });

  // The pre-push hook runs this suite with GIT_DIR pointing at the repository being pushed. Its
  // child processes once inherited it, and a hook asked about a scratch repository answered
  // about the pushed one instead.
  it("ignores the GIT_DIR of a git hook running the suite", async () => {
    const pushed = await mkdtemp(join(tmpdir(), "ccgh-pushed-"));

    execFileSync("git", ["init", "-q", "-b", "elsewhere"], { cwd: pushed });
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "i"],
      { cwd: pushed },
    );

    const suite = nodeSpawnSync(
      "bun",
      ["test", "./hooks/run.test.ts", "--test-name-pattern", "judges the branch"],
      { cwd: root, env: { ...process.env, GIT_DIR: join(pushed, ".git") }, encoding: "utf8" },
    );

    expect(suite.status, suite.stderr).toBe(0);
  });
});

describe("the tests", () => {
  // Only the helper may start a process through Bun's own API: it is the one that hands the
  // child an explicit environment, which that API needs to honour what the preload removed.
  it("start their processes through tests/processes.ts", async () => {
    const files = [
      ...new Bun.Glob("**/*.test.ts").scanSync({ cwd: root }),
      ...new Bun.Glob("tests/**/*.ts").scanSync({ cwd: root }),
    ].filter((file) => !file.includes("node_modules"));
    const direct = new RegExp(["Bun", "spawn"].join("\\."));
    const offenders: string[] = [];

    for (const file of new Set(files.map((name) => name.replaceAll("\\", "/")))) {
      if (file === "tests/processes.ts") continue;

      if (direct.test(await readFile(join(root, file), "utf8"))) offenders.push(file);
    }

    expect(offenders.sort()).toEqual([]);
  });
});
