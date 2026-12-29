import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createGitHubClient } from "../bridge/github";
import { shellIn } from "../bridge/iteration-branch";
import { runPush } from "./bridge";

const CONTENT = "docs/ccgh-bridge";
const REFERENCE = "app/2026-12-28-2009-a";
const ITERATION = "app/iterations/2026-12-28-2009-a";
const TASK = `${ITERATION}/tasks/01-a.md`;
const BOT = "github-actions[bot]";

const spec = `---
title: A
status: active
depends_on: []
impacts: []
validated_by: someone
launched_by: someone
launched_tasks:
  - tasks/01-a.md
---

Prose.
`;

const task = `---
title: A
order: 1
issue: null
github:
  state: null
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

let box: string;
let home: string;
let root: string;
let said: string;
let issues: Array<{ number: number; author: string; body: string }>;
let wrote: string[];
let restore: Array<() => void>;

const git = (...args: string[]): string => shellIn(root)({ command: "git", args });

// GitHub as its REST API answers, so that what the client asks is under test too.
const github = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const request = new Request(input, init);
  const path = new URL(request.url).pathname.replace("/repos/o/r", "");
  const answer = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    });

  if (request.method !== "GET") wrote.push(`${request.method} ${path}`);

  if (request.method === "POST" && path === "/issues") {
    issues.push({ number: 50, author: BOT, body: JSON.parse(await request.text()).body });

    return answer({ number: 50 }, 201);
  }

  if (path === "/user") return answer({ message: "Resource not accessible by integration" }, 403);
  if (request.method === "GET" && path === "/issues") {
    return answer(
      issues.map(({ number, author, body }) => ({
        number,
        title: "A",
        state: "open",
        body,
        user: { login: author },
      })),
    );
  }
  if (request.method === "GET" && path === "/milestones") {
    return answer([{ title: REFERENCE, number: 1 }]);
  }

  return answer(request.method === "GET" ? [] : { number: 1 });
};

const push = ({ dryRun = false }: { dryRun?: boolean } = {}) =>
  runPush({
    root: join(root, CONTENT),
    content: CONTENT,
    client: createGitHubClient({ token: "none", owner: "o", repo: "r" }),
    repository: "o/r",
    base: "main",
    dryRun,
  });

const numberOnBranch = (): string | undefined => {
  git("fetch", "-q", "origin");

  return /^issue: (.*)$/m.exec(git("show", `origin/${REFERENCE}:${CONTENT}/${TASK}`))?.[1];
};

beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), "bridge-push-strangers-"));
  root = join(box, "clone");
  mkdirSync(root);
  home = process.cwd();
  said = "";
  wrote = [];

  shellIn(box)({ command: "git", args: ["init", "-q", "--bare", "-b", "main", "origin.git"] });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "bot@test");
  git("config", "user.name", "bot");
  git("config", "core.autocrlf", "false");
  git("remote", "add", "origin", join(box, "origin.git"));

  for (const [file, text] of Object.entries({
    "app/index.md": "---\ntitle: App\nsummary: The app.\n---\n\nProse.\n",
    [`${ITERATION}/spec.md`]: spec,
    [TASK]: task,
  })) {
    mkdirSync(dirname(join(root, CONTENT, file)), { recursive: true });
    writeFileSync(join(root, CONTENT, file), text);
  }

  git("add", ".");
  git("commit", "-qm", "Launch");
  git("push", "-q", "origin", "main", `main:refs/heads/${REFERENCE}`);

  // The bridge commits where the process stands, which must never be the real clone.
  process.chdir(root);

  const fetched = spyOn(globalThis, "fetch").mockImplementation(github as typeof fetch);
  const out = spyOn(process.stdout, "write").mockImplementation((text) => {
    said += text;

    return true;
  });

  restore = [fetched, out].map((spy) => () => spy.mockRestore());
});

afterEach(() => {
  for (const put of restore) put();
  process.chdir(home);
  rmSync(box, { recursive: true, force: true });
});

describe("ccgh bridge push, when somebody copied the mark of a task", () => {
  it("creates the issue of the task and writes its number, not theirs", async () => {
    issues = [{ number: 42, author: "somebody", body: `Mine\n<!-- generated-from: ${TASK} -->` }];

    await push();

    expect(wrote).toEqual(["POST /issues"]);
    expect(numberOnBranch()).toBe("50");
    expect(said).toContain(`left #42 alone: it names ${TASK}, but the bridge did not open it`);
  });

  it("is not stopped by a mark that names a task the iteration does not have", async () => {
    const absent = `${ITERATION}/tasks/02-none.md`;

    issues = [{ number: 42, author: "somebody", body: `<!-- generated-from: ${absent} -->` }];

    await push();

    expect(wrote).toEqual(["POST /issues"]);
    expect(numberOnBranch()).toBe("50");
    expect(said).toContain(`left #42 alone: it names ${absent}, but the bridge did not open it`);
  });

  it("names it in a dry run, and writes nothing", async () => {
    issues = [{ number: 42, author: "somebody", body: `<!-- generated-from: ${TASK} -->` }];

    await push({ dryRun: true });

    expect(wrote).toEqual([]);
    expect(said).toContain("left #42 alone");
    expect(said).toContain("create-issue");
  });

  it("still gives a task the number of an issue it opened in a run that was cut short", async () => {
    issues = [{ number: 42, author: BOT, body: `<!-- generated-from: ${TASK} -->` }];

    await push();

    expect(wrote).toEqual(["PATCH /issues/42"]);
    expect(numberOnBranch()).toBe("42");
    expect(said).toBe("");
  });
});
