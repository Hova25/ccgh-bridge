import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const preload = join(import.meta.dir, "temporary-directory.ts");

const witness = (target: string) =>
  [
    'import { it } from "bun:test";',
    'import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";',
    'import { tmpdir } from "node:os";',
    'import { join } from "node:path";',
    'it("leaves a repository with a junction behind", () => {',
    '  const root = mkdtempSync(join(tmpdir(), "ccgh-host-"));',
    '  mkdirSync(join(root, "node_modules"));',
    `  symlinkSync(${JSON.stringify(target)}, join(root, "node_modules", "prettier"), "junction");`,
    "});",
    "",
  ].join("\n");

describe("the test preload", () => {
  it("removes what a test run creates under the temporary directory, and nothing a junction points to", () => {
    const sandbox = mkdtempSync(join(tmpdir(), "ccgh-preload-"));
    const temporary = join(sandbox, "temporary");
    const suite = join(sandbox, "suite");
    const target = join(sandbox, "installed");

    for (const directory of [temporary, suite, target]) mkdirSync(directory);
    writeFileSync(join(target, "keep.txt"), "kept");
    writeFileSync(join(suite, "witness.test.ts"), witness(target));

    const result = spawnSync(
      process.execPath,
      ["test", `--preload=${preload}`, "./witness.test.ts"],
      {
        cwd: suite,
        env: { ...process.env, TMPDIR: temporary, TEMP: temporary, TMP: temporary },
        encoding: "utf8",
      },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(readdirSync(temporary)).toEqual([]);
    expect(existsSync(join(target, "keep.txt"))).toBe(true);
  });
});
