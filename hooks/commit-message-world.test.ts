import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "../tests/processes";
import { native } from "./commit";
import { shell } from "./shell";

let root = "";

const git = (...args: string[]) =>
  spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], {
    cwd: root,
  });

const write = async (file: string, text: string) => {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), text, "utf8");
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-message-"));
  git("init", "-q", "-b", "main");
  await write("a.txt", "a\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe("what the repository says of a commit's message", () => {
  it("is that a merge is being concluded, until it is", async () => {
    git("switch", "-q", "-c", "other");
    await write("a.txt", "b\n");
    git("commit", "-qam", "b");
    git("switch", "-q", "main");
    await write("a.txt", "c\n");
    git("commit", "-qam", "c");

    expect(shell({ directory: root }).isMerging?.()).toBe(false);

    git("merge", "other");
    expect(shell({ directory: root }).isMerging?.()).toBe(true);

    git("merge", "--abort");
    expect(shell({ directory: root }).isMerging?.()).toBe(false);
  });

  it("is whether a git hook checks messages", async () => {
    expect(shell({ directory: root }).commitMessageHook?.()).toBe("absent");

    await write(".git/hooks/commit-msg", "#!/bin/sh\nexit 1\n");
    chmodSync(join(root, ".git/hooks/commit-msg"), 0o755);

    expect(shell({ directory: root }).commitMessageHook?.()).not.toBe("absent");
  });

  it("is the text of a file named from where the command runs", async () => {
    await write("sub/m.txt", "why\n");

    expect(shell({ directory: join(root, "sub") }).textOf?.("m.txt")).toBe("why\n");
    expect(shell({ directory: root }).textOf?.(join(root, "sub", "m.txt"))).toBe("why\n");
    expect(shell({ directory: root }).textOf?.("m.txt")).toBeNull();
  });
});

// Git Bash mounts the user's temporary directory there.
describe.if(process.platform === "win32")("a path under /tmp", () => {
  it("is in the user's temporary directory, and no other path is", () => {
    expect(resolve(native("/tmp/m.txt"))).toBe(resolve(tmpdir(), "m.txt"));
    expect(native("/tmpfile")).toBe("/tmpfile");
    expect(native("/c/tmp/m.txt")).toBe("c:/tmp/m.txt");
  });

  it("is where the text of a file named there is read", () => {
    expect(shell({ directory: root }).textOf?.(`/tmp/${basename(root)}/a.txt`)).toBe("a\n");
  });
});
