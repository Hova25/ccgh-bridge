import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createGitHubClient } from "../bridge/github";
import { shellIn } from "../bridge/iteration-branch";
import { run, runFixes } from "./bridge";

const CONTENT = "docs/ccgh-bridge";
const RECORD = "app/fixes/2026-12-28-2009-a.md";
const BRANCH = "fix/app/a";
const ENV = { GITHUB_TOKEN: "none", GITHUB_REPOSITORY: "o/r" };

type Sent = { method: string; path: string; body: Record<string, unknown> };

let root: string;
let sent: Sent[];
let said: string;
let issue: Record<string, unknown>;
let pull: Record<string, unknown>;
let timeline: Array<Record<string, unknown>>;
let restore: Array<() => void>;

const git = (...args: string[]): string => shellIn(root)({ command: "git", args });

const commit = ({ files, message }: { files: Record<string, string>; message: string }) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }

  git("add", ".");
  git("commit", "-qm", message);
};

const closePull = () => {
  Object.assign(pull, { state: "closed", closed_at: "2026-12-28T20:11:00Z" });
};

// GitHub as its REST API answers, so that what the client asks and how it reads the answer are
// under test too.
const github = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const request = new Request(input, init);
  const { pathname, searchParams } = new URL(request.url);
  const path = pathname.replace("/repos/o/r", "");
  const answer = (value: unknown) =>
    new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });

  if (request.method !== "GET") {
    const body = JSON.parse(await request.text());

    sent.push({ method: request.method, path, body });

    if (path === "/issues/14") {
      Object.assign(issue, body);
      timeline.push({
        event: body.state === "closed" ? "closed" : "reopened",
        actor: { login: "github-actions[bot]" },
        created_at: "2026-12-28T20:12:00Z",
      });
    }

    if (path === "/issues/14/comments") {
      timeline.push({
        event: "commented",
        actor: { login: "github-actions[bot]" },
        user: { login: "github-actions[bot]" },
        created_at: "2026-12-28T20:12:00Z",
        body: body.body,
      });
    }

    return answer({});
  }

  if (path === "/user") return new Response("{}", { status: 403 });
  if (path === "/milestones") return answer([]);
  if (path === "/issues") return answer([issue]);
  if (path === "/issues/14/timeline") return answer(timeline);
  if (path === "/pulls") {
    return answer(pull.state === searchParams.get("state") ? [pull] : []);
  }

  throw new Error(`not expected: ${request.method} ${path}`);
};

const bridge = (verb: string): Promise<number> => run({ argv: [verb], cwd: root, env: ENV });

// What the checkout of ccgh-sync gives when a pull request closes unmerged: refs/pull/<n>/merge,
// which carries the record although main does not.
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "bridge-fix-issues-"));
  sent = [];
  said = "";
  timeline = [];
  issue = {
    number: 14,
    title: "A",
    state: "open",
    user: { login: "github-actions[bot]" },
    body: `Text\n<!-- generated-from: ${RECORD} -->`,
  };
  pull = {
    number: 11,
    state: "open",
    merged_at: null,
    closed_at: null,
    body: "A fix.\n\nCloses #14\n",
    head: { ref: BRANCH, repo: { id: 1 } },
    base: { ref: "main", repo: { id: 1 } },
  };

  git("init", "-q", "-b", "main");
  git("config", "user.email", "bot@test");
  git("config", "user.name", "bot");
  commit({
    files: {
      [`${CONTENT}/app/index.md`]: "---\ntitle: App\nsummary: The app.\n---\n\nProse.\n",
    },
    message: "Start",
  });
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("switch", "-qc", BRANCH);
  commit({
    files: {
      [`${CONTENT}/${RECORD}`]:
        "---\ntitle: A\ndate: 2026-12-28\nissue: 14\npr: 11\n---\n\n# A\n\nWhat was wrong.\n",
    },
    message: "A fix",
  });

  const fetched = spyOn(globalThis, "fetch").mockImplementation(github as typeof fetch);
  const out = spyOn(process.stdout, "write").mockImplementation((text) => {
    said += text;

    return true;
  });
  const err = spyOn(process.stderr, "write").mockImplementation((text) => {
    said += text;

    return true;
  });

  restore = [fetched, out, err].map((spy) => () => spy.mockRestore());
});

afterEach(() => {
  for (const put of restore) put();
  rmSync(root, { recursive: true, force: true });
});

describe("ccgh bridge, once the pull request of a fix is closed without being merged", () => {
  it("closes the issue at the sync, though the checkout carries the record", async () => {
    closePull();

    expect(await bridge("sync")).toBe(0);
    expect(sent.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /issues/14/comments",
      "PATCH /issues/14",
    ]);
    expect(sent[1]?.body).toEqual({ state: "closed", state_reason: "not_planned" });
    expect(said).toContain("closed #14: its pull request #11 was closed without being merged");
  });

  it("closes it at night when no sync did, and is green that night and the next", async () => {
    closePull();
    git("switch", "-q", "main");

    expect(await bridge("reconcile")).toBe(0);
    expect(issue.state).toBe("closed");

    const writes = sent.length;

    expect(await bridge("reconcile")).toBe(0);
    expect(sent).toHaveLength(writes);
  });

  it("opens it again when the pull request is", async () => {
    closePull();
    await bridge("sync");
    Object.assign(pull, { state: "open", closed_at: null });
    sent = [];

    await runFixes({
      world: {
        root: join(root, CONTENT),
        content: CONTENT,
        client: createGitHubClient({ token: "none", owner: "o", repo: "r" }),
        repository: "o/r",
        base: "main",
        dryRun: false,
      },
      branch: BRANCH,
      arriving: [`${CONTENT}/${RECORD}`],
      pullRequest: 11,
      run: (input) => (input.command === "gh" ? (pull.body as string) : shellIn(root)(input)),
    });

    expect(sent.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /issues/14/comments",
      "PATCH /issues/14",
    ]);
    expect(issue.state).toBe("open");
    expect(said).toContain("reopened #14: the open pull request #11 brings");
  });

  it("stays red at night for an issue no closed pull request explains", async () => {
    git("switch", "-q", "main");
    Object.assign(pull, { body: "", head: { ref: "fix/app/other", repo: { id: 1 } } });

    expect(await bridge("reconcile")).toBe(1);
    expect(sent).toEqual([]);
    expect(said).toContain(
      `abandoned: #14 was opened for ${RECORD}, which is not on main; no closed pull request of this fix was found`,
    );
  });

  it("does not trust a pull request from a fork", async () => {
    git("switch", "-q", "main");
    Object.assign(pull, { head: { ref: BRANCH, repo: null } });
    closePull();

    expect(await bridge("reconcile")).toBe(1);
    expect(sent).toEqual([]);
  });
});
