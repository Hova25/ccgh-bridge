import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { GitHubClient, RemoteState } from "../bridge/github";
import { shellIn } from "../bridge/iteration-branch";
import { runSync } from "./bridge";

const REFERENCE = "engine/2026-01-01-0900-probe";
const SHIP = `bot/ship/${REFERENCE}`;
const CONTENT = "docs/probe";
const SPEC = `${CONTENT}/engine/iterations/2026-01-01-0900-probe/spec.md`;
const TASK = `${CONTENT}/engine/iterations/2026-01-01-0900-probe/tasks/01-a.md`;

const spec = `---
title: Probe
status: active
depends_on: []
impacts: []
validated_by: someone
launched_by: someone
---

Prose.
`;

const task = `---
title: A
order: 1
issue: 7
github:
  state: open
  pr: null
  merged_at: null
  synced_at: null
---

# A

Prose.

**Files**

- Create: \`a.ts\`

**Interfaces**

- Produces: \`a\`.
`;

let root: string;
let author: string;
let runner: string;
let opened: string[];

const git = (...args: string[]): string => shellIn(author)({ command: "git", args });

const commit = ({ files, message }: { files: Record<string, string>; message: string }) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(author, file)), { recursive: true });
    writeFileSync(join(author, file), text);
  }

  git("add", ".");
  git("commit", "-qm", message);
};

const clone = (path: string) => {
  const at = shellIn(root);

  at({
    command: "git",
    args: ["clone", "-q", "-c", "core.autocrlf=false", join(root, "origin"), path],
  });
  shellIn(path)({ command: "git", args: ["config", "user.email", "bot@test"] });
  shellIn(path)({ command: "git", args: ["config", "user.name", "bot"] });
};

const remoteHead = (branch: string): string =>
  git("ls-remote", "origin", `refs/heads/${branch}`).split("\t")[0] ?? "";

const shown = ({ branch, file }: { branch: string; file: string }): string => {
  git("fetch", "-q", "origin", `refs/heads/${branch}`);

  return git("show", `FETCH_HEAD:${file}`);
};

const sync = async (state: "open" | "closed") => {
  const at = shellIn(runner);
  const remote: RemoteState = {
    milestones: [REFERENCE],
    issues: [{ number: 7, title: "A", body: "", state }],
  };

  // What the workflow's checkout gives each run: main as it now is.
  at({ command: "git", args: ["fetch", "-q", "origin"] });
  at({ command: "git", args: ["checkout", "-q", "--detach", "origin/main"] });

  return runSync({
    world: {
      root: join(runner, CONTENT),
      content: CONTENT,
      client: { readState: async () => remote } as unknown as GitHubClient,
      repository: "o/r",
      base: "main",
      dryRun: false,
    },
    run: (input) => {
      if (input.command !== "gh") return at(input);
      if (input.args[1] === "list") return "[]";

      opened.push(input.args.join(" "));

      return "";
    },
  });
};

// An iteration launched and worked on in its branch, whose shipping pull request is merged while
// the branch stays on the remote, as GitHub leaves it unless it is told to delete it.
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "bridge-sync-"));
  author = join(root, "author");
  runner = join(root, "runner");
  opened = [];

  shellIn(root)({ command: "git", args: ["init", "-q", "--bare", "-b", "main", "origin"] });
  clone(author);
  git("switch", "-qc", "main");
  commit({
    files: {
      [`${CONTENT}/engine/index.md`]: "---\ntitle: Engine\nsummary: The engine.\n---\n\nProse.\n",
      [SPEC]: spec.replace("active", "ready").replace(/^launched_by.*$/m, "launched_by: null"),
      [TASK]: task,
    },
    message: "Validate",
  });
  git("switch", "-qc", REFERENCE);
  commit({ files: { [SPEC]: spec, "a.ts": "export {};\n" }, message: "Launch and implement" });
  git("switch", "-q", "main");
  git("merge", "-q", "--no-ff", "-m", "Ship", REFERENCE);
  git("push", "-q", "origin", "main", REFERENCE);
  clone(runner);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("ccgh bridge sync, once an iteration is merged and its branch was kept", () => {
  it("ships it through a pull request to main, and leaves the branch alone", async () => {
    const kept = remoteHead(REFERENCE);

    expect(await sync("closed")).toEqual({ mirrored: 1, shipped: 1 });

    expect(remoteHead(REFERENCE)).toBe(kept);
    expect(shown({ branch: SHIP, file: SPEC })).toContain("status: shipped");
    expect(shown({ branch: SHIP, file: TASK })).toContain("state: closed");
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain(`--base main --head ${SHIP} --label engine --label completed`);
    expect(opened[0]).not.toContain("no longer exists");
  });

  it("does so even after the bridge wrote on the kept branch", async () => {
    git("switch", "-q", REFERENCE);
    commit({
      files: {
        [SPEC]: spec.replace("active", "shipped"),
        [TASK]: task.replace("state: open", "state: closed"),
      },
      message: `[bot] Ship ${REFERENCE}`,
    });
    git("push", "-q", "origin", REFERENCE);

    expect((await sync("closed")).shipped).toBe(1);
    expect(shown({ branch: SHIP, file: SPEC })).toContain("status: shipped");
  });

  it("writes nothing more once main says shipped", async () => {
    await sync("closed");
    git("fetch", "-q", "origin", SHIP);
    git("switch", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "Merge the bridge's pull request", "FETCH_HEAD");
    git("push", "-q", "origin", "main", `:${SHIP}`);

    expect(await sync("closed")).toEqual({ mirrored: 0, shipped: 0 });
    expect(remoteHead(SHIP)).toBe("");
  });

  it("still writes on a branch that holds work main does not have", async () => {
    git("switch", "-q", REFERENCE);
    commit({ files: { "b.ts": "export {};\n" }, message: "Not merged yet" });
    git("push", "-q", "origin", REFERENCE);

    expect((await sync("closed")).shipped).toBe(1);
    expect(remoteHead(SHIP)).toBe("");
    expect(shown({ branch: REFERENCE, file: SPEC })).toContain("status: shipped");
    expect(readFileSync(join(runner, SPEC), "utf8")).toContain("status: active");
  });

  it("still writes a mirror on the branch of an iteration in progress", async () => {
    commit({
      files: { [TASK]: task.replace("state: open", "state: closed") },
      message: "A mirror that no longer agrees",
    });
    git("push", "-q", "origin", "main", `main:${REFERENCE}`);

    expect(await sync("open")).toEqual({ mirrored: 1, shipped: 0 });
    expect(remoteHead(SHIP)).toBe("");
    expect(shown({ branch: REFERENCE, file: TASK })).toContain("state: open");
  });
});
