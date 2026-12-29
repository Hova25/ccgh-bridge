import { describe, expect, it } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { linkPackage } from "../tests/host";
import { heartOf, madeUpSecrets } from "../tests/made-up-secrets";

const checkout = fileURLToPath(new URL("..", import.meta.url));
const script = join(checkout, "scripts", "secrets.ts");

const repository = async () => {
  const root = mkdtempSync(join(tmpdir(), "ccgh-secrets-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
  const write = (path: string, text: string) => writeFileSync(join(root, path), text);
  const look = () => {
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });

    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  git("init", "-q", "-b", "main");
  await linkPackage({ home: root, name: "secretlint" });
  copyFileSync(join(checkout, ".secretlintrc.json"), join(root, ".secretlintrc.json"));
  write(".gitignore", "node_modules/\n.env\n");
  write("clean.ts", "export const clean = 1;\n");
  git("add", ".");

  return { root, git, write, look };
};

describe("looking for secrets in the files git tracks", () => {
  it("passes a repository that holds none", async () => {
    const { look } = await repository();

    expect(look()).toEqual({ status: 0, output: "" });
  });

  it.each(Object.entries(madeUpSecrets()))("refuses %s, and never prints it", async (_, secret) => {
    const { git, write, look } = await repository();

    write("leak.txt", `value = ${secret}\n`);
    git("add", "leak.txt");

    const { status, output } = look();

    expect(status).toBe(1);
    expect(output).toContain("leak.txt");
    expect(output).not.toContain(heartOf(secret));
  });

  it("reads a tracked file that .gitignore names, and leaves an untracked one alone", async () => {
    const { git, write, look } = await repository();

    write(".env", `TOKEN=${madeUpSecrets()["an npm token"]}\n`);
    expect(look().status).toBe(0);

    git("add", "-f", ".env");
    expect(look().status).toBe(1);
  });

  it("passes over a tracked file deleted from the working tree", async () => {
    const { root, look } = await repository();

    rmSync(join(root, "clean.ts"));
    expect(look().status).toBe(0);
  });

  it("refuses to answer when secretlint is not installed", async () => {
    const { root, look } = await repository();

    rmSync(join(root, "node_modules"), { recursive: true });

    const { status, output } = look();

    expect(status).toBe(1);
    expect(output).toContain("run bun install");
  });

  it("is part of verify, which CI runs on Linux, Windows and macOS", () => {
    const { scripts } = JSON.parse(readFileSync(join(checkout, "package.json"), "utf8"));

    expect(scripts.secrets).toBe("bun scripts/secrets.ts");
    expect(scripts.verify).toContain("bun run secrets && ");
  });
});
