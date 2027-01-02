import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "../tests/processes";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

let root = "";
let spec = "";

const ccgh = (...args: string[]): string => {
  const { exitCode, stdout } = spawnSync(["bun", at("../bin/ccgh"), ...args], { cwd: root });

  expect(exitCode).toBe(0);

  return stdout.toString();
};

const refusalOf = async ({ tool, call }: { tool: string; call: Record<string, unknown> }) => {
  const child = spawn(["bun", at("./run.ts")], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });

  child.stdin.write(
    JSON.stringify({ tool_name: tool, cwd: root, tool_input: { file_path: spec, ...call } }),
  );
  await child.stdin.end();

  const [said, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);

  expect(code).toBe(said === "" ? 0 : 2);

  return said;
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-scaffolded-"));
  await writeFile(join(root, "ccgh.json"), '{ "check": [] }', "utf8");
  expect(spawnSync(["git", "init", "-q", "-b", "work"], { cwd: root }).exitCode).toBe(0);
  ccgh("scaffold", "domain", "app");

  const written = ccgh("scaffold", "iteration", "app/demo");
  const named = written.split("\n").find((line) => line.trim().endsWith("spec.md")) ?? "";

  spec = join(root, "docs", "ccgh-bridge", ...named.trim().split(/[\\/]/));
  await mkdir(dirname(spec), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a specification the scaffold wrote", () => {
  it("can be written in full as a draft, and promoted by no edit", async () => {
    const scaffolded = await readFile(spec, "utf8");

    expect(scaffolded).toContain("status: draft");
    expect(
      await refusalOf({ tool: "Write", call: { content: `${scaffolded}\nThe problem.\n` } }),
    ).toBe("");
    expect(
      await refusalOf({ tool: "Edit", call: { old_string: "draft", new_string: "ready" } }),
    ).toContain("Refusing to change status from draft to ready.");
  });
});
