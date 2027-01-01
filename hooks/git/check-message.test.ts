import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "../../tests/processes";

const checkout = join(import.meta.dir, "..", "..");
const script = join(import.meta.dir, "check-message.ts").replaceAll("\\", "/");
const bun = process.execPath.replaceAll("\\", "/");
const dated = "2026-01-01-0900-probe";
const good = `fix(app): judge a command\n\nIt was wrong.\n\nRecord: ${dated}\n`;

let root = "";

const git = (...args: string[]): { code: number | null; said: string } => {
  const { exitCode, stderr } = spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
    { cwd: root },
  );

  return { code: exitCode, said: stderr.toString() };
};

const write = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};

const commit = ({ message, files = {} }: { message: string; files?: Record<string, string> }) => {
  for (const [file, text] of Object.entries(files)) write(file, text);

  write(".git/message", message);
  git("add", "-A");

  return git("commit", "-q", "--allow-empty", "-F", ".git/message");
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ccgh-check-message-"));
  git("init", "-q", "-b", "main");
  write(".git/hooks/commit-msg", `#!/bin/sh\nexec "${bun}" "${script}" "$1"\n`);
  chmodSync(join(root, ".git/hooks/commit-msg"), 0o755);
  write("a.txt", "a\n");
  write(`docs/ccgh-bridge/app/fixes/${dated}.md`, "x\n");
});

afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

describe("the git hook that judges a message", () => {
  it("is the one this repository installs", () => {
    expect(readFileSync(join(checkout, ".husky", "commit-msg"), "utf8")).toBe(
      'bun hooks/git/check-message.ts "$1"\n',
    );
  });

  it("lets the first commit through, then refuses a message outside the format", () => {
    expect(commit({ message: "first" }).code).toBe(0);

    const { code, said } = commit({ message: "Update things", files: { "b.txt": "b\n" } });

    expect(code).not.toBe(0);
    expect(said).toContain("Refusing this commit message:\n- The title is not");
    expect(commit({ message: good }).code).toBe(0);
  });

  it("reads the message as git will record it, without an editor's comments", () => {
    commit({ message: "first" });

    const shown = `${good}\n# Please enter the commit message\n# ------------------------ >8 ------------------------\n# Do not modify the line above.\ndiff --git a/a b/a\n`;

    expect(commit({ message: shown })).toMatchObject({ code: 0 });
  });

  it("asks no record for content that belongs to none", () => {
    commit({ message: "first" });

    const message = "docs(app): decide\n\nIt had to be.\n";

    expect(
      commit({ message, files: { "docs/ccgh-bridge/app/decisions/001-x.md": "x\n" } }).code,
    ).toBe(0);
    expect(commit({ message, files: { "b.txt": "b\n" } }).said).toContain("No `Record:` line");
  });

  it("lets a merge and a revert through, with the messages git writes", () => {
    commit({ message: "first" });
    git("switch", "-q", "-c", "side");
    commit({ message: good, files: { "b.txt": "b\n" } });
    git("switch", "-q", "main");
    commit({ message: good, files: { "c.txt": "c\n" } });

    expect(git("merge", "--no-ff", "--no-edit", "side")).toMatchObject({ code: 0 });
    expect(git("revert", "--no-edit", "HEAD^1")).toMatchObject({ code: 0 });
  });

  it("lets a conflicting merge be concluded", () => {
    commit({ message: "first" });
    git("switch", "-q", "-c", "side");
    commit({ message: good, files: { "a.txt": "b\n" } });
    git("switch", "-q", "main");
    commit({ message: good, files: { "a.txt": "c\n" } });
    git("merge", "side");
    write("a.txt", "d\n");
    git("add", "a.txt");

    expect(git("commit", "-q", "-m", "Merge side")).toMatchObject({ code: 0 });
  });

  it("says nothing when ccgh.json turns the convention off", () => {
    commit({ message: "first", files: { "ccgh.json": '{ "commits": { "convention": false } }' } });

    expect(commit({ message: "Update things" }).code).toBe(0);
  });
});
