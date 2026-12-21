import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "../../tests/processes";

const entry = join(import.meta.dir, "..", "..", "bin", "ccgh");

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-base-"));
  await mkdir(join(root, ".git"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

// Run as the skills run it, so that the command's registration in bin/ccgh is tested too.
const base = () => {
  const child = spawnSync(["bun", entry, "base"], { cwd: root });

  return {
    code: child.exitCode,
    printed: child.stdout.toString(),
    complained: child.stderr.toString(),
  };
};

describe("ccgh base", () => {
  it("prints main when ccgh.json names no base", () => {
    expect(base()).toMatchObject({ code: 0, printed: "main\n" });
  });

  it("prints the base ccgh.json names", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "base": "develop" }', "utf8");

    expect(base()).toMatchObject({ code: 0, printed: "develop\n" });
  });

  it("fails on a ccgh.json that is not JSON, rather than printing a branch it guessed", async () => {
    await writeFile(join(root, "ccgh.json"), "{ nope", "utf8");

    const answer = base();

    expect(answer).toMatchObject({ code: 1, printed: "" });
    expect(answer.complained).toContain("ccgh.json is not valid JSON");
  });
});
