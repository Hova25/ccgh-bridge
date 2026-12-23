import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shell } from "./shell";

let directory = "";

const configure = (check: string[]) =>
  writeFile(join(directory, "ccgh.json"), JSON.stringify({ check }), "utf8");

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "ccgh-shell-"));
  await mkdir(join(directory, ".git"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("the shell's check", () => {
  it("reports nothing when every command passes", async () => {
    await configure(["bun --version"]);

    expect(shell({ directory }).check()).toBe("");
  });

  it("reports a command that cannot start, rather than taking silence for a pass", async () => {
    await configure(["no-such-check-command-anywhere"]);

    expect(shell({ directory }).check()).toMatch(/^no-such-check-command-anywhere: could not run/);
  });

  it("reports a command that fails without printing anything", async () => {
    await configure(["bun -e process.exit(3)"]);

    expect(shell({ directory }).check()).toMatch(/exited with 3/);
  });

  it("runs each command as written, in the repository's root, with nothing appended", async () => {
    await configure(["bun -e console.log(process.cwd(),process.argv.length);process.exit(1)"]);
    await mkdir(join(directory, "deep", "deeper"), { recursive: true });

    const said = shell({ directory: join(directory, "deep", "deeper") }).check();
    const [, where, count] = said.match(/^(.+) (\d+)$/) ?? [];

    // macOS keeps its temporary directory behind a link, and a process names the place it leads to.
    expect(realpathSync(where as string)).toBe(realpathSync(directory));
    expect(count).toBe("1");
  });
});
