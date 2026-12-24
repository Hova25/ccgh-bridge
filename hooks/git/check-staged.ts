import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { refusalIn } from "../../src/refused-program";

const regularFile = new Set(["100644", "100755"]);
const configurations = ["biome.json", "biome.jsonc"];
// Well below the 32,767 characters Windows allows a command line, whatever the path lengths.
const argumentBudget = 8000;

const gitIn =
  (root: string) =>
  (args: string[]): Buffer =>
    execFileSync("git", args, { cwd: root, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });

// `--raw -z` gives ":<old mode> <new mode> <old id> <new id> <status>" then the path, each ended
// by a NUL. Renames are listed as an addition, so every entry carries exactly one path.
export const stagedRegularFiles = (raw: string): string[] => {
  const fields = raw.split("\0");
  const files: string[] = [];

  for (let index = 0; index + 1 < fields.length; index += 2) {
    const [, mode = ""] = (fields[index] ?? "").slice(1).split(" ");
    const path = fields[index + 1] ?? "";

    if (regularFile.has(mode) && path) files.push(path);
  }

  return files;
};

export const batches = ({ paths, budget }: { paths: string[]; budget: number }): string[][] =>
  paths.reduce<string[][]>((groups, path) => {
    const last = groups.at(-1);
    const used = last?.reduce((total, entry) => total + entry.length + 1, 0) ?? budget;

    if (last && used + path.length + 1 <= budget) last.push(path);
    else groups.push([path]);

    return groups;
  }, []);

export const checkStaged = ({ directory }: { directory: string }): number => {
  const root = gitIn(directory)(["rev-parse", "--show-toplevel"]).toString("utf8").trim();
  const git = gitIn(root);
  const staged = stagedRegularFiles(
    git(["diff", "--cached", "--raw", "-z", "--no-renames", "--diff-filter=ACMT"]).toString("utf8"),
  );

  if (staged.length === 0) return 0;

  const biome = join(root, "node_modules", "@biomejs", "biome", "bin", "biome");

  if (!existsSync(biome)) {
    console.error(`Biome is not installed in ${join(root, "node_modules")}: run bun install.`);
    return 1;
  }

  const copy = mkdtempSync(join(tmpdir(), "ccgh-staged-"));

  try {
    for (const path of staged) {
      mkdirSync(dirname(join(copy, path)), { recursive: true });
      writeFileSync(join(copy, path), git(["cat-file", "blob", `:${path}`]));
    }

    // A staged configuration is the one the commit records, so it is not replaced.
    for (const name of configurations) {
      if (!staged.includes(name) && existsSync(join(root, name))) {
        copyFileSync(join(root, name), join(copy, name));
      }
    }

    let status = 0;

    for (const paths of batches({ paths: staged, budget: argumentBudget })) {
      const result = spawnSync(
        process.execPath,
        [biome, "check", "--no-errors-on-unmatched", "--files-ignore-unknown=true", ...paths],
        { cwd: copy, stdio: "inherit" },
      );

      if (result.status !== 0) status = result.status ?? 1;
    }

    // Biome writes straight to the terminal, which keeps its colours but not its words: when it
    // failed, asking its version tells whether it started at all.
    if (status !== 0) {
      const { stderr } = spawnSync(process.execPath, [biome, "--version"], { encoding: "utf8" });
      const refusal = refusalIn({ report: stderr ?? "" });

      if (refusal) console.error(refusal);
    }

    return status;
  } finally {
    rmSync(copy, { recursive: true, force: true, maxRetries: 3 });
  }
};

if (import.meta.main) process.exitCode = checkStaged({ directory: process.cwd() });
