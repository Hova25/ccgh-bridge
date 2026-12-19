import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { changedFiles, homeOf, run } from "./require-a-home";

const content = "apps/development-documentation/src/content";

describe("homeOf", () => {
  it("gives a pull request into an iteration branch the iteration as its home", () => {
    expect(
      homeOf({
        base: "harness/2026-09-14-1200-recording-quick-fixes",
        changed: ["src/a.ts"],
        content,
      }),
    ).toEqual({
      kind: "iteration-branch",
      detail: "harness/2026-09-14-1200-recording-quick-fixes",
    });
  });

  it("finds the iteration a change into main belongs to", () => {
    expect(
      homeOf({
        base: "main",
        changed: ["src/a.ts", `${content}/harness/iterations/2026-09-14-1200-x/spec.md`],
        content,
      }),
    ).toEqual({ kind: "iteration", detail: "harness/2026-09-14-1200-x" });
  });

  it("finds the fix a change into main belongs to", () => {
    expect(
      homeOf({
        base: "main",
        changed: ["src/a.ts", `${content}/harness/fixes/2026-09-14-1200-x.md`],
        content,
      }),
    ).toEqual({ kind: "fix", detail: "harness/fixes/2026-09-14-1200-x.md" });
  });

  it("accepts a change that only touches content", () => {
    expect(
      homeOf({ base: "main", changed: [`${content}/harness/guide/conventions.md`], content }),
    ).toEqual({
      kind: "content-only",
      detail: "",
    });
  });

  it("accepts a change that touches nothing", () => {
    expect(homeOf({ base: "main", changed: [], content })).toEqual({
      kind: "content-only",
      detail: "",
    });
  });

  it("refuses code into main that belongs to nothing", () => {
    expect(homeOf({ base: "main", changed: ["src/a.ts"], content })).toBeNull();
  });

  it("refuses code into main alongside a fix in the wrong place", () => {
    expect(
      homeOf({
        base: "main",
        changed: ["src/a.ts", `${content}/harness/decisions/004-x.md`],
        content,
      }),
    ).toBeNull();
  });
});

describe("the content path it recognises", () => {
  it("follows the repository's own content root rather than the origin's", () => {
    expect(
      homeOf({
        base: "main",
        changed: ["src/a.ts", "docs/engine/fixes/2026-01-01-0900-probe.md"],
        content: "docs",
      }),
    ).toEqual({ kind: "fix", detail: "engine/fixes/2026-01-01-0900-probe.md" });
  });

  it("honours a content directory that is neither docs nor the origin's", () => {
    expect(
      homeOf({
        base: "main",
        changed: ["site/src/content/engine/iterations/2026-01-01-0900-probe/spec.md"],
        content: "site/src/content",
      }),
    ).toEqual({ kind: "content-only", detail: "" });
  });

  it("does not let a dot in the content directory match anything", () => {
    expect(
      homeOf({
        base: "main",
        changed: ["dxcs/engine/fixes/2026-01-01-0900-probe.md"],
        content: "d.cs",
      }),
    ).toBeNull();
  });
});

const git = ({ cwd, args }: { cwd: string; args: string[] }): void => {
  execFileSync("git", args, { cwd, stdio: "ignore" });
};

// A clone whose origin has `main`, standing on a branch that adds the given files.
const pullRequest = async ({ files }: { files: string[] }): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ccgh-home-"));
  const origin = join(root, "origin.git");
  const clone = join(root, "clone");

  git({ cwd: root, args: ["init", "-q", "--bare", "-b", "main", origin] });
  git({ cwd: root, args: ["clone", "-q", origin, clone] });
  git({
    cwd: clone,
    args: [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "base",
    ],
  });
  git({ cwd: clone, args: ["push", "-q", "origin", "HEAD:refs/heads/main"] });
  git({ cwd: clone, args: ["switch", "-q", "-c", "work"] });

  for (const file of files) {
    await mkdir(dirname(join(clone, file)), { recursive: true });
    await writeFile(join(clone, file), "x\n");
  }

  git({ cwd: clone, args: ["add", "-A"] });
  git({
    cwd: clone,
    args: [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "work",
    ],
  });

  return clone;
};

describe("changedFiles", () => {
  it("reads every changed name whole, whatever characters it holds", async () => {
    const files = ["my file.ts", "a$(touch PWNED).ts", "src/b;c.ts"];
    const clone = await pullRequest({ files });

    expect(changedFiles({ cwd: clone, base: "main" }).sort()).toEqual([...files].sort());
  });

  it("compares with the base on origin, not with a local branch of that name", async () => {
    const clone = await pullRequest({ files: ["src/a.ts"] });

    git({ cwd: clone, args: ["branch", "-f", "main", "HEAD"] });

    expect(changedFiles({ cwd: clone, base: "main" })).toEqual(["src/a.ts"]);
  });
});

describe("run", () => {
  const quietly = async (input: Parameters<typeof run>[0]): Promise<number> => {
    const write = process.stderr.write;

    process.stderr.write = () => true;

    try {
      return await run(input);
    } finally {
      process.stderr.write = write;
    }
  };

  it("takes the base from the pull request event when none is given", async () => {
    const clone = await pullRequest({ files: ["src/a.ts"] });

    expect(await quietly({ argv: [], cwd: clone, environment: { GITHUB_BASE_REF: "main" } })).toBe(
      1,
    );
  });

  it("finds the home of a change it listed itself", async () => {
    const clone = await pullRequest({
      files: ["src/a b.ts", "docs/ccgh-bridge/engine/fixes/2026-01-01-0900-probe.md"],
    });

    expect(await quietly({ argv: ["main"], cwd: clone, environment: {} })).toBe(0);
  });

  it("refuses in one line, naming the base, when it cannot be fetched", async () => {
    const clone = await pullRequest({ files: ["src/a.ts"] });
    let said = "";
    const write = process.stderr.write;

    process.stderr.write = (chunk: string | Uint8Array) => {
      said += String(chunk);

      return true;
    };

    try {
      expect(await run({ argv: ["no-such-branch"], cwd: clone, environment: {} })).toBe(2);
    } finally {
      process.stderr.write = write;
    }

    expect(said).toContain("no-such-branch");
    expect(said).not.toContain("    at ");
  });

  it("refuses rather than guess when no base is known", async () => {
    const clone = await pullRequest({ files: [] });

    expect(await quietly({ argv: [], cwd: clone, environment: {} })).toBe(2);
  });
});
