import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createGitHubClient } from "../bridge/github";
import { shellIn } from "../bridge/iteration-branch";
import { filesArriving, runFixes } from "./bridge";

const CONTENT = "docs/ccgh-bridge";
const RECORD = "app/fixes/2026-12-28-2009-a.md";
const PATH = `${CONTENT}/${RECORD}`;
const BRANCH = "fix/app/a";
const OTHER = "fix/app/a-again";
const BOT = "github-actions[bot]";
const MARK = `<!-- generated-from: ${RECORD} -->`;

type Pull = {
  number: number;
  state: "open" | "closed";
  branch: string;
  body: string;
  files: Array<{ filename: string; status: string }>;
  fork?: boolean;
};

let box: string;
let home: string;
let root: string;
let said: string;
let issues: Array<{ number: number; author: string; body: string }>;
let pulls: Pull[];
let person: string | null;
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

const record = ({ issue, pr }: { issue: number | null; pr: number | null }): string =>
  `---\ntitle: A\ndate: 2026-12-28\nissue: ${issue}\npr: ${pr}\n---\n\n# A\n\nWhat was wrong.\n`;

const pull = (over: Partial<Pull> & { number: number }): Pull => ({
  state: "open",
  branch: BRANCH,
  body: "A fix.",
  files: [{ filename: PATH, status: "added" }],
  ...over,
});

const closed = pull({ number: 11, state: "closed", body: "A fix.\n\nCloses #14\n" });

const push = ({
  branch,
  issue,
  pr,
}: {
  branch: string;
  issue: number | null;
  pr: number | null;
}) => {
  git("switch", "-qc", branch);
  commit({ files: { [PATH]: record({ issue, pr }) }, message: "A fix" });
  git("push", "-q", "origin", branch);
};

const landOnMain = ({ issue, pr }: { issue: number | null; pr: number | null }) => {
  const from = git("rev-parse", "--abbrev-ref", "HEAD");

  git("switch", "-q", "main");
  commit({ files: { [PATH]: record({ issue, pr }) }, message: "Landed" });
  git("push", "-q", "origin", "main");
  git("switch", "-q", from);
};

const answerOf = (one: Pull) => ({
  number: one.number,
  state: one.state,
  merged_at: null,
  closed_at: one.state === "open" ? null : "2026-12-28T20:11:00Z",
  body: one.body,
  head: { ref: one.branch, repo: { id: one.fork ? 2 : 1 } },
  base: { ref: "main", repo: { id: 1 } },
});

// GitHub as its REST API answers, so that what the client asks is under test too.
const github = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const request = new Request(input, init);
  const { pathname, searchParams } = new URL(request.url);
  const path = pathname.replace("/repos/o/r", "");
  const answer = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    });

  if (request.method === "POST" && path === "/issues") {
    const { body } = JSON.parse(await request.text());

    const number = issues.length === 0 ? 14 : Math.max(...issues.map((one) => one.number)) + 1;

    issues.push({ number, author: BOT, body });

    return answer({ number }, 201);
  }

  if (request.method !== "GET") return answer({});
  if (path === "/user") {
    return person === null
      ? answer({ message: "Resource not accessible by integration" }, 403)
      : answer({ login: person });
  }
  if (path === "/issues") {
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

  const files = /^\/pulls\/(\d+)\/files$/.exec(path);

  if (files) return answer(pulls.find((one) => one.number === Number(files[1]))?.files ?? []);

  if (path === "/pulls") {
    const head = searchParams.get("head")?.replace("o:", "");
    const state = searchParams.get("state");

    return answer(
      pulls
        .filter((one) => !head || one.branch === head)
        .filter((one) => state === "all" || one.state === state)
        .toSorted((a, b) => b.number - a.number)
        .map(answerOf),
    );
  }

  return answer([]);
};

const fixes = ({ number, dryRun = false }: { number: number; dryRun?: boolean }) => {
  const under = pulls.find((one) => one.number === number) as Pull;

  git("fetch", "-q", "origin");
  git("switch", "-q", under.branch);
  git("reset", "-q", "--hard", `origin/${under.branch}`);

  return runFixes({
    world: {
      root: join(root, CONTENT),
      content: CONTENT,
      client: createGitHubClient({ token: "none", owner: "o", repo: "r" }),
      repository: "o/r",
      base: "main",
      dryRun,
    },
    branch: under.branch,
    arriving: filesArriving({ declared: undefined, base: "main", run: shellIn(root) }),
    pullRequest: number,
    run: (input) => {
      if (input.command !== "gh") return shellIn(root)(input);
      if (input.args[1] === "edit") under.body = input.args.at(-1) as string;

      return under.body;
    },
  });
};

const pushed = (branch: string) => {
  git("fetch", "-q", "origin");

  const text = git("show", `origin/${branch}:${PATH}`);

  return {
    issue: /^issue: (.*)$/m.exec(text)?.[1],
    pr: /^pr: (.*)$/m.exec(text)?.[1],
    commits: Number(git("rev-list", "--count", `origin/main..origin/${branch}`)),
  };
};

const bodyOf = (number: number) => pulls.find((one) => one.number === number)?.body;

beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), "bridge-fix-numbers-"));
  root = join(box, "clone");
  mkdirSync(root);
  said = "";
  home = process.cwd();
  person = null;
  issues = [{ number: 14, author: BOT, body: `Text\n\n---\nA fix.\n${MARK}` }];
  pulls = [closed];

  shellIn(box)({ command: "git", args: ["init", "-q", "--bare", "-b", "main", "origin.git"] });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "bot@test");
  git("config", "user.name", "bot");
  git("config", "core.autocrlf", "false");
  git("remote", "add", "origin", join(box, "origin.git"));
  commit({
    files: {
      [`${CONTENT}/app/index.md`]: "---\ntitle: App\nsummary: The app.\n---\n\nProse.\n",
    },
    message: "Start",
  });
  git("push", "-q", "origin", "main");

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

describe("ccgh bridge fixes, when a pull request takes over the record of a fix", () => {
  it("writes the number of the pull request that brings the record, once", async () => {
    push({ branch: OTHER, issue: 14, pr: 11 });
    pulls.push(pull({ number: 12, branch: OTHER }));

    await fixes({ number: 12 });

    expect(pushed(OTHER)).toEqual({ issue: "14", pr: "12", commits: 2 });
    expect(bodyOf(12)).toBe("A fix.\n\nCloses #14\n");

    await fixes({ number: 12 });

    expect(pushed(OTHER).commits).toBe(2);
  });

  it("does so for a new pull request of the same branch", async () => {
    push({ branch: BRANCH, issue: 14, pr: 11 });
    pulls.push(pull({ number: 12 }));

    await fixes({ number: 12 });

    expect(pushed(BRANCH)).toEqual({ issue: "14", pr: "12", commits: 2 });
  });

  it("gives back its issue to a record cut before the bridge wrote it", async () => {
    push({ branch: OTHER, issue: null, pr: null });
    pulls.push(pull({ number: 12, branch: OTHER }));

    await fixes({ number: 12 });

    expect(pushed(OTHER)).toEqual({ issue: "14", pr: "12", commits: 2 });
    expect(bodyOf(12)).toBe("A fix.\n\nCloses #14\n");
    expect(issues).toHaveLength(1);
  });

  it("says what it would write, and writes nothing, in a dry run", async () => {
    push({ branch: OTHER, issue: null, pr: null });
    pulls.push(pull({ number: 12, branch: OTHER }));

    await fixes({ number: 12, dryRun: true });

    expect(pushed(OTHER)).toEqual({ issue: "null", pr: "null", commits: 1 });
    expect(said).toContain(`would write issue 14, pr 12 in ${RECORD}`);
  });

  it("leaves a record the base branch already has", async () => {
    push({ branch: OTHER, issue: 14, pr: 11 });
    landOnMain({ issue: 14, pr: 11 });
    pulls.push(pull({ number: 12, branch: OTHER }));

    await fixes({ number: 12 });

    expect(pushed(OTHER)).toMatchObject({ pr: "11" });
  });
});

describe("ccgh bridge fixes, when two open pull requests carry one record", () => {
  it("leaves the number alone and says so", async () => {
    push({ branch: OTHER, issue: 14, pr: 11 });
    pulls = [pull({ number: 11 }), pull({ number: 12, branch: OTHER })];

    await fixes({ number: 12 });

    expect(pushed(OTHER)).toEqual({ issue: "14", pr: "11", commits: 1 });
    expect(said).toContain(
      `${RECORD} keeps its pr as it is: the open pull requests #11 and #12 both carry it`,
    );
  });

  it("still gives the record its issue", async () => {
    push({ branch: OTHER, issue: null, pr: null });
    pulls = [pull({ number: 11 }), pull({ number: 12, branch: OTHER })];

    await fixes({ number: 12 });

    expect(pushed(OTHER)).toEqual({ issue: "14", pr: "null", commits: 2 });
    expect(bodyOf(12)).toBe("A fix.\n\nCloses #14\n");
  });
});

describe("ccgh bridge fixes, when it looks for the issue of a record", () => {
  const nothingWritten = async () => {
    push({ branch: OTHER, issue: null, pr: null });
    pulls.push(pull({ number: 12, branch: OTHER }));

    await fixes({ number: 12 });

    expect(pushed(OTHER)).toEqual({ issue: "null", pr: "null", commits: 1 });
    expect(bodyOf(12)).toBe("A fix.");
  };

  it("writes nothing when several are its own, and names them", async () => {
    issues.push({ number: 15, author: BOT, body: `Text\n${MARK}` });

    await nothingWritten();
    expect(said).toContain(
      `nothing is written in ${RECORD}: the bridge opened several issues for it, #14 and #15`,
    );
  });

  it("knows its own when the action writes with a person's token", async () => {
    person = "maintainer";
    issues = [{ number: 14, author: "maintainer", body: `Text\n${MARK}` }];
    push({ branch: OTHER, issue: null, pr: null });
    pulls.push(pull({ number: 12, branch: OTHER }));

    await fixes({ number: 12 });

    expect(pushed(OTHER)).toMatchObject({ issue: "14", pr: "12" });
  });
});

describe("ccgh bridge fixes, when somebody copied the mark of a fix", () => {
  const theirs = { number: 14, author: "somebody", body: `Mine\n${MARK}` };
  const alone = `left #14 alone: it names ${RECORD}, but the bridge did not open it`;

  beforeEach(() => {
    issues = [theirs];
    push({ branch: BRANCH, issue: null, pr: null });
    pulls = [pull({ number: 11 })];
  });

  it("creates the issue of the fix, and names theirs", async () => {
    await fixes({ number: 11 });

    expect(pushed(BRANCH)).toEqual({ issue: "15", pr: "11", commits: 2 });
    expect(bodyOf(11)).toBe("A fix.\n\nCloses #15\n");
    expect(issues[0]).toEqual(theirs);
    expect(said).toContain(alone);
  });

  it("names it in a dry run too", async () => {
    await fixes({ number: 11, dryRun: true });

    expect(issues).toEqual([theirs]);
    expect(said).toContain(alone);
    expect(said).toContain(`create issue for ${RECORD}`);
  });
});

describe("ccgh bridge fixes, for the first pull request of a fix", () => {
  it("creates the issue and writes both numbers", async () => {
    issues = [];
    push({ branch: BRANCH, issue: null, pr: null });
    pulls = [pull({ number: 11 })];

    await fixes({ number: 11 });

    expect(pushed(BRANCH)).toEqual({ issue: "14", pr: "11", commits: 2 });
    expect(bodyOf(11)).toBe("A fix.\n\nCloses #14\n");
  });
});
