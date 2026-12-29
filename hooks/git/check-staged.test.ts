import { describe, expect, it } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { linkPackage, withRefusedBiome } from "../../tests/host";
import { heartOf, madeUpSecrets } from "../../tests/made-up-secrets";
import { batches } from "./batches";
import { stagedRegularFiles } from "./check-staged";

const script = fileURLToPath(new URL("./check-staged.ts", import.meta.url));
const configuration = fileURLToPath(new URL("../../biome.json", import.meta.url));
const secretsConfiguration = fileURLToPath(new URL("../../.secretlintrc.json", import.meta.url));

const good = "export const b = 2;\n";
const badFormat = "export const b   =  2\n";
const badLint = "export interface A {\n  a: string;\n}\n";

const repository = async () => {
  const root = mkdtempSync(join(tmpdir(), "ccgh-check-staged-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };

  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  await linkPackage({ home: root, name: "@biomejs/biome" });
  await linkPackage({ home: root, name: "secretlint" });
  copyFileSync(configuration, join(root, "biome.json"));
  copyFileSync(secretsConfiguration, join(root, ".secretlintrc.json"));
  write(".gitignore", "node_modules/\n");
  write("kept.ts", "export const kept = 1;\n");
  git("add", ".");
  git("commit", "-q", "-m", "base");

  const check = () => {
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });

    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  return { root, git, write, check };
};

describe("checking the staged content", () => {
  it("passes a staged file Biome accepts and refuses one it does not", async () => {
    for (const [text, status] of [
      [good, 0],
      [badFormat, 1],
      [badLint, 1],
    ] as const) {
      const { git, write, check } = await repository();

      write("b.ts", text);
      git("add", "b.ts");

      expect(check().status, text).toBe(status);
    }
  });

  it.skipIf(process.platform !== "win32")("says when Windows refuses to start Biome", async () => {
    const { git, write, check } = await repository();

    write("b.ts", good);
    git("add", "b.ts");

    const { program, result } = await withRefusedBiome(check);

    expect(result.status).toBe(1);
    expect(result.output).toContain(`Windows did not start ${program}.`);

    write("b.ts", badFormat);
    git("add", "b.ts");
    expect(check().output).not.toContain("Windows did not start");
  });

  it("judges the staged copy of a partially staged file, not the working tree's", async () => {
    const refused = await repository();

    refused.write("b.ts", badFormat);
    refused.git("add", "b.ts");
    refused.write("b.ts", good);
    expect(refused.check().status).toBe(1);

    const passed = await repository();

    passed.write("b.ts", good);
    passed.git("add", "b.ts");
    passed.write("b.ts", badFormat);
    expect(passed.check().status).toBe(0);
  });

  it("checks a new file, and passes a commit that only deletes one", async () => {
    const added = await repository();

    added.write("deep/new.ts", badFormat);
    added.git("add", "deep/new.ts");
    expect(added.check().status).toBe(1);

    const deleted = await repository();

    deleted.git("rm", "-q", "kept.ts");
    expect(deleted.check().status).toBe(0);
  });

  it.each(Object.entries(madeUpSecrets()))("refuses %s, and never prints it", async (_, secret) => {
    const { git, write, check } = await repository();

    write("notes.md", `value = ${secret}\n`);
    git("add", "notes.md");

    const { status, output } = check();

    expect(status).toBe(1);
    expect(output).toContain("notes.md");
    expect(output).not.toContain(heartOf(secret));
  });

  it("looks for a secret in the staged copy, whatever .gitignore and the working tree say", async () => {
    const { git, write, check } = await repository();

    write(".gitignore", "node_modules/\n.env\n");
    write(".env", `TOKEN=${madeUpSecrets()["an npm token"]}\n`);
    git("add", ".gitignore");
    git("add", "-f", ".env");
    write(".env", "TOKEN=\n");

    expect(check().status).toBe(1);
  });

  it("refuses a commit when secretlint is not installed", async () => {
    const { root, git, write, check } = await repository();

    rmSync(join(root, "node_modules", "secretlint"), { recursive: true });
    write("b.ts", good);
    git("add", "b.ts");

    const { status, output } = check();

    expect(status).toBe(1);
    expect(output).toContain("run bun install");
  });

  it("keeps a name with spaces whole", async () => {
    for (const [text, status] of [
      [badFormat, 1],
      [good, 0],
    ] as const) {
      const { git, write, check } = await repository();

      write("dir with space/b c.ts", text);
      git("add", ".");

      expect(check().status, text).toBe(status);
    }
  });

  it("leaves to Biome the files biome.json excludes or Biome does not handle", async () => {
    const { git, write, check } = await repository();

    write("bun.lock", "{ bad\n");
    write("notes.md", "# Notes\n");
    write("action.yml", "a:   1\n");
    git("add", ".");

    expect(check().status).toBe(0);
  });

  it("reads the blob's own line endings, whatever core.autocrlf says", async () => {
    const { git, write, check } = await repository();

    git("config", "core.autocrlf", "true");
    write("b.ts", good);
    git("add", "b.ts");
    // The copy a checkout leaves on disk under autocrlf, which Biome refuses: only the blob is read.
    write("b.ts", good.replaceAll("\n", "\r\n"));

    expect(check().status).toBe(0);
  });

  it("uses the staged biome.json rather than the working tree's", async () => {
    const { root, git, write, check } = await repository();
    const tabs = `{ "formatter": { "indentStyle": "tab" } }\n`;

    write("biome.json", tabs);
    git("add", "biome.json");
    write("b.ts", "export const f = () => {\n\treturn 1;\n};\n");
    git("add", "b.ts");
    copyFileSync(configuration, join(root, "biome.json"));

    expect(check().status).toBe(0);
  });

  it("leaves out symbolic links and submodules, whose blob is a path or a commit", async () => {
    const { root, git, check } = await repository();
    const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], {
      cwd: root,
      input: badFormat,
      encoding: "utf8",
    }).trim();

    git("update-index", "--add", "--cacheinfo", `120000,${blob},link.ts`);
    git("update-index", "--add", "--cacheinfo", `160000,${git("rev-parse", "HEAD")},module`);

    expect(check().status).toBe(0);
  });

  it("checks the first commit of a repository, which has no HEAD yet", async () => {
    const { git, write, check } = await repository();

    git("update-ref", "-d", "HEAD");
    write("b.ts", badFormat);
    git("add", "b.ts");

    expect(check().status).toBe(1);
  });

  it("runs no Biome when nothing is staged", async () => {
    const { check } = await repository();

    expect(check()).toEqual({ status: 0, output: "" });
  });

  it("refuses, naming the cure, when Biome is not installed", async () => {
    const { root, git, write, check } = await repository();

    write("b.ts", good);
    git("add", "b.ts");
    // rmSync removes the junction without entering it, so the checkout's Biome stays.
    rmSync(join(root, "node_modules"), { recursive: true, force: true });

    const result = check();

    expect(result.status).toBe(1);
    expect(result.output).toContain("run bun install");
  });

  it("removes its copy of the staged files", async () => {
    const { git, write, check } = await repository();
    const before = readdirSync(tmpdir()).filter((name) => name.startsWith("ccgh-staged-"));

    write("b.ts", badFormat);
    git("add", "b.ts");
    check();

    expect(readdirSync(tmpdir()).filter((name) => name.startsWith("ccgh-staged-"))).toEqual(before);
  });
});

describe("stagedRegularFiles", () => {
  it("keeps the regular files of git's raw listing, executable or not", () => {
    const raw = [
      ":000000 100644 0000000 1111111 A",
      "a b.ts",
      ":100644 100755 1111111 2222222 M",
      "run.ts",
      ":000000 120000 0000000 3333333 A",
      "link.ts",
      ":000000 160000 0000000 4444444 A",
      "module",
      "",
    ].join("\0");

    expect(stagedRegularFiles(raw)).toEqual(["a b.ts", "run.ts"]);
  });

  it("is empty for an empty listing", () => {
    expect(stagedRegularFiles("")).toEqual([]);
  });
});

describe("batches", () => {
  it("splits the paths so that no batch exceeds the budget", () => {
    expect(batches({ paths: ["aaaa", "bbbb", "cc", "dddddddddd"], budget: 10 })).toEqual([
      ["aaaa", "bbbb"],
      ["cc"],
      ["dddddddddd"],
    ]);
  });

  it("keeps every path, in order", () => {
    const paths = Array.from({ length: 50 }, (_, index) => `src/file-${index}.ts`);

    expect(batches({ paths, budget: 100 }).flat()).toEqual(paths);
  });
});
