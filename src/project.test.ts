import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contentDirectory, contentRoot, repositoryRoot } from "./project";

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-"));
  await mkdir(join(root, ".git"));
  await mkdir(join(root, "packages", "deep"), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the repository root", () => {
  it("is the directory holding .git", () => {
    expect(repositoryRoot({ from: root })).toBe(root);
  });

  it("is found from any directory below it", () => {
    expect(repositoryRoot({ from: join(root, "packages", "deep") })).toBe(root);
  });

  it("accepts a worktree, where .git is a file rather than a directory", async () => {
    const worktree = await mkdtemp(join(tmpdir(), "ccgh-worktree-"));
    await writeFile(join(worktree, ".git"), `gitdir: ${join(root, ".git")}\n`, "utf8");

    expect(repositoryRoot({ from: worktree })).toBe(worktree);

    await rm(worktree, { recursive: true, force: true });
  });

  it("says where it looked when there is no repository", () => {
    expect(() => repositoryRoot({ from: tmpdir() })).toThrow(/no repository above/);
  });
});

describe("the content root", () => {
  it("is its own directory under docs, by convention", () => {
    expect(contentRoot({ from: root })).toBe(join(root, "docs", "ccgh-bridge"));
  });

  it("leaves a repository's own docs alone", async () => {
    await mkdir(join(root, "docs", "guides"), { recursive: true });
    await writeFile(join(root, "docs", "README.md"), "# Getting started\n", "utf8");

    expect(contentRoot({ from: root })).not.toBe(join(root, "docs"));
  });

  it("is whatever ccgh.json says, relative to the repository", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "content": "apps/site/src/content" }', "utf8");

    expect(contentRoot({ from: root })).toBe(join(root, "apps/site/src/content"));
  });

  it("falls back to the convention when ccgh.json carries no content key", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "other": true }', "utf8");

    expect(contentRoot({ from: root })).toBe(join(root, "docs", "ccgh-bridge"));
  });

  it("refuses a malformed ccgh.json rather than silently using the convention", async () => {
    await writeFile(join(root, "ccgh.json"), "{ not json", "utf8");

    expect(() => contentRoot({ from: root })).toThrow(/ccgh\.json is not valid JSON/);
  });

  // It read the content key on its own and fell back to the convention on a number, so the
  // checks ran against a directory the repository never named.
  it("refuses a content key that is not a string, as every other reader does", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "content": 5 }', "utf8");

    expect(() => contentRoot({ from: root })).toThrow("ccgh.json: content must be a string");
  });
});

describe("the content directory", () => {
  // Rules compare it with git's paths and with each other's, which always use a forward slash.
  it("is relative to the repository and written with forward slashes on every platform", () => {
    expect(contentDirectory({ from: root })).toBe("docs/ccgh-bridge");
  });

  it("follows ccgh.json", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "content": "apps/site/content" }', "utf8");

    expect(contentDirectory({ from: root })).toBe("apps/site/content");
  });
});
