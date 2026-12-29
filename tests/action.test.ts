import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";
import { spawnSync } from "./processes";

const root = fileURLToPath(new URL("..", import.meta.url));

const action = async (): Promise<string> => readFile(join(root, "action.yml"), "utf8");

type Step = { run?: string; env?: Record<string, string> };

const steps = async (): Promise<Step[]> =>
  (load(await action()) as { runs: { steps: Step[] } }).runs.steps;

// GitHub pastes every ${{ }} into the text before anything runs; the step is replayed the same
// way, so that what reaches bash is exactly what the runner would hand it.
const substitute = ({ text, values }: { text: string; values: Record<string, string> }): string =>
  text.replace(/\$\{\{\s*([\w.]+)\s*\}\}/g, (_, name: string) => values[name] ?? "");

// On Windows the first bash on the PATH is often the WSL launcher, which runs nothing without a
// distribution; the runner's bash is the one Git for Windows ships beside git itself.
const bash = (): string => {
  if (process.platform !== "win32") return "bash";

  // git can resolve to Git\cmd or to Git\mingw64\bin, so the install's root is searched for.
  let directory = dirname(Bun.which("git") ?? "");

  for (let depth = 0; depth < 4; depth += 1) {
    const shipped = join(directory, "bin", "bash.exe");

    if (existsSync(shipped)) return shipped;

    directory = dirname(directory);
  }

  throw new Error("no Git for Windows bash beside git to replay the step");
};

const runCommandStep = async ({
  command,
}: {
  command: string;
}): Promise<{ arguments: string[]; pwned: boolean }> => {
  const step = (await steps()).find((candidate) => candidate.run?.includes("bin/ccgh"));
  const workspace = await mkdtemp(join(tmpdir(), "ccgh-action-"));
  const actionPath = join(workspace, "action").replaceAll("\\", "/");

  await mkdir(join(actionPath, "bin"), { recursive: true });
  await writeFile(join(actionPath, "bin", "ccgh"), "#!/usr/bin/env bash\nprintf '%s\\n' \"$@\"\n", {
    mode: 0o755,
  });

  const values = {
    "inputs.command": command,
    "inputs.token": "token",
    "github.action_path": actionPath,
  };
  const env = Object.fromEntries(
    Object.entries(step?.env ?? {}).map(([name, value]) => [
      name,
      substitute({ text: value, values }),
    ]),
  );

  try {
    const child = spawnSync(
      [
        bash(),
        "--noprofile",
        "--norc",
        "-eo",
        "pipefail",
        "-c",
        substitute({ text: step?.run ?? "", values }),
      ],
      { cwd: workspace, env: { ...process.env, ...env, GITHUB_ACTION_PATH: actionPath } },
    );

    return {
      arguments: child.stdout.toString().split("\n").filter(Boolean),
      pwned: existsSync(join(workspace, "PWNED")),
    };
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
};

describe("the composite action", () => {
  it("is composite, because a Docker action would rebuild an image on every run", async () => {
    expect(await action()).toMatch(/using:\s*["']?composite/);
  });

  it("installs where GitHub put it, not where the workflow is running", async () => {
    const body = await action();

    expect(body).toContain("github.action_path");
    expect(body).toContain("--frozen-lockfile");
  });

  it("installs without the plugin's git hooks, and without what only its development needs", async () => {
    const install = (await steps()).find(({ run }) => run?.startsWith("bun install"));

    expect(install?.run?.split(" ")).toContain("--production");
    expect(install?.run?.split(" ")).toContain("--ignore-scripts");
  });

  it("carries the token itself, because GitHub does not put it in the environment", async () => {
    const body = await action();

    expect(body).toContain("github.token");
    expect(body).toContain("GITHUB_TOKEN:");
  });

  it("commits as somebody, because git refuses a commit from nobody", async () => {
    expect(await action()).toContain("user.email");
  });

  it("takes a whole command, so that validating uses the same action as mirroring", async () => {
    const body = await action();

    expect(body).toMatch(/inputs:\s*\n\s*command:/);
    expect(body).not.toMatch(/bridge \$\{\{ inputs\.command/);
  });

  it("interpolates no expression into a shell script, where it would be read as code", async () => {
    for (const step of await steps()) {
      expect(step.run ?? "").not.toContain("${{");
    }
  });

  it("hands ccgh the words of its command, never what a shell would make of them", async () => {
    const command = "require-a-home main a$(touch PWNED).ts b`touch PWNED`.ts c;touch PWNED *";
    const result = await runCommandStep({ command });

    expect(result.pwned).toBe(false);
    expect(result.arguments).toEqual([
      "require-a-home",
      "main",
      "a$(touch",
      "PWNED).ts",
      "b`touch",
      "PWNED`.ts",
      "c;touch",
      "PWNED",
      "*",
    ]);
  });

  it("still splits an ordinary command into its words", async () => {
    const result = await runCommandStep({ command: "bridge  push\n--dry-run" });

    expect(result.arguments).toEqual(["bridge", "push", "--dry-run"]);
  });

  it("is exercised by this repository through a path, and never pinned to a tag", async () => {
    const directory = join(root, ".github/workflows");
    const bodies = await Promise.all(
      (await readdir(directory)).map((name) => readFile(join(directory, name), "utf8")),
    );

    // The path form is what makes the action testable by the pull request that changes it.
    expect(bodies.some((body) => body.includes("uses: ./"))).toBe(true);

    // The reference form is exercised too, because both addresses are the same file and only
    // the path is reached otherwise. What it must never be is a tag.
    expect(bodies.some((body) => /uses:\s*[\w-]+\/ccgh-bridge@/.test(body))).toBe(true);

    for (const body of bodies) {
      expect(body).not.toMatch(/uses:\s*[\w-]+\/ccgh-bridge@v/);
    }
  });
});
