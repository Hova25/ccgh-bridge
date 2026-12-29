import { beforeEach, describe, expect, it } from "bun:test";
import type { GitHubClient, IssueEvent, PullRequest, RemoteIssue } from "./github";
import { settleFixIssues } from "./settle";

const FILE = "app/fixes/2026-12-28-2009-a.md";
const CONTENT = "docs/ccgh-bridge";
const BRIDGE = "github-actions[bot]";
const HUMAN = "someone";

let clock: number;
let account: string;
let issues: RemoteIssue[];
let pulls: PullRequest[];
let history: IssueEvent[];
let onBase: string[];
let said: string[];
let calls: string[];

const now = (): string => new Date(Date.UTC(2026, 11, 28, 20, 0, clock++)).toISOString();

const issue = (): RemoteIssue => issues[0] as RemoteIssue;

const setIssue = ({ state, actor }: { state: "open" | "closed"; actor: string }) => {
  issue().state = state;
  history.push({
    kind: state === "closed" ? "closed" : "reopened",
    actor,
    at: now(),
    body: "",
  });
};

const pull = (over: Partial<PullRequest> = {}): PullRequest => ({
  number: 11,
  branch: "fix/app/a",
  own: true,
  state: "open",
  merged: false,
  closedAt: null,
  body: "A fix.\n\nCloses #14\n",
  ...over,
});

const closePull = () => {
  pulls = pulls.map((item) => ({ ...item, state: "closed", closedAt: now() }));
};

const reopenPull = () => {
  pulls = pulls.map((item) => ({ ...item, state: "open", closedAt: null }));
};

const comments = (): string[] =>
  history.filter((event) => event.kind === "commented").map((event) => event.body);

const client = {
  account: async () => {
    calls.push("account");

    return account;
  },
  readState: async () => ({ issues: structuredClone(issues), milestones: [] }),
  pullRequests: async (state: "open" | "closed") => {
    calls.push(`pulls:${state}`);

    return pulls.filter((item) => item.state === state);
  },
  issueHistory: async () => structuredClone(history),
  comment: async ({ body }: { body: string }) => {
    history.push({ kind: "commented", actor: account, at: now(), body });
  },
  closeIssue: async () => setIssue({ state: "closed", actor: account }),
  reopenIssue: async () => setIssue({ state: "open", actor: account }),
} as unknown as GitHubClient;

const settle = (over: { dryRun?: boolean; only?: "reopen" } = {}) =>
  settleFixIssues({
    client,
    content: CONTENT,
    base: "main",
    dryRun: false,
    run: ({ args }) => {
      calls.push(args.join(" "));

      return onBase.map((file) => `${CONTENT}/${file}\0`).join("");
    },
    say: (line) => said.push(line),
    ...over,
  });

beforeEach(() => {
  clock = 0;
  account = BRIDGE;
  issues = [
    {
      number: 14,
      title: "A",
      body: `Text\n<!-- generated-from: ${FILE} -->`,
      state: "open",
      author: BRIDGE,
    },
  ];
  pulls = [pull()];
  history = [];
  onBase = [];
  said = [];
  calls = [];
});

describe("the issue of a fix whose pull request is closed without being merged", () => {
  it("is closed, with a comment naming the pull request", async () => {
    closePull();

    expect(await settle()).toEqual({ closed: [14], reopened: [], left: [] });
    expect(issue().state).toBe("closed");
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toStartWith(
      "The pull request of this fix, #11, was closed without being merged, so the bridge closes this issue. It opens it again if a pull request brings the fix back.\n",
    );
  });

  it("is named in the run's log, with the reason", async () => {
    closePull();
    await settle();

    expect(said).toEqual([
      `closed #14: its pull request #11 was closed without being merged, and ${FILE} is not on main`,
    ]);
  });

  it("is commented once, however many passes follow", async () => {
    closePull();
    await settle();

    expect(await settle()).toEqual({ closed: [], reopened: [], left: [] });
    expect(comments()).toHaveLength(1);
  });

  it("is closed without a second comment when a run stopped between the two", async () => {
    closePull();
    await settle();
    history = history.filter((event) => event.kind === "commented");
    issue().state = "open";

    expect((await settle()).closed).toEqual([14]);
    expect(comments()).toHaveLength(1);
  });

  it("is only announced by a dry run", async () => {
    closePull();

    await settle({ dryRun: true });

    expect(issue().state).toBe("open");
    expect(history).toEqual([]);
    expect(said[0]).toStartWith("would close #14: ");
  });

  it("is found by the fix's branch when the body closes nothing", async () => {
    pulls = [pull({ body: "" })];
    closePull();

    expect((await settle()).closed).toEqual([14]);
  });
});

describe("the issue of a fix that is not abandoned", () => {
  it("stays open while its pull request is", async () => {
    expect(await settle()).toEqual({ closed: [], reopened: [], left: [] });
    expect(issue().state).toBe("open");
  });

  it("stays open while another branch's pull request closes it", async () => {
    closePull();
    pulls.push(pull({ number: 17, branch: "fix/app/a-again" }));

    expect(await settle()).toEqual({ closed: [], reopened: [], left: [] });
    expect(issue().state).toBe("open");
  });

  it("is left alone once the record is on the base branch", async () => {
    closePull();
    onBase = [FILE];

    expect(await settle()).toEqual({ closed: [], reopened: [], left: [] });
    expect(calls).toEqual([`ls-tree -r -z --name-only origin/main -- ${CONTENT}`]);
  });

  it("is a fix's: the issue of a task is never read", async () => {
    issue().body = "<!-- generated-from: app/iterations/2026-12-28-2009-x/tasks/01-a.md -->";
    closePull();

    expect(await settle()).toEqual({ closed: [], reopened: [], left: [] });
    expect(calls).toEqual([]);
  });
});

describe("the issue of a fix nobody can explain", () => {
  it("is reported and left open when no pull request is found", async () => {
    pulls = [];

    const { closed, left } = await settle();

    expect(closed).toEqual([]);
    expect(left).toEqual([
      { issue: 14, file: FILE, reason: "no closed pull request of this fix was found" },
    ]);
    expect(issue().state).toBe("open");
  });

  it("is reported when its last pull request was merged and the record is missing", async () => {
    closePull();
    pulls.push(pull({ number: 17, state: "closed", merged: true, closedAt: now() }));

    const { closed, left } = await settle();

    expect(closed).toEqual([]);
    expect(left[0]?.reason).toBe("its pull request #17 was merged");
  });

  it("is reported when the only pull request closing it came from a fork", async () => {
    pulls = [pull({ own: false })];
    closePull();

    expect((await settle()).closed).toEqual([]);
  });

  it("is reported when a human opened it again, and never closed over them", async () => {
    closePull();
    await settle();
    setIssue({ state: "open", actor: HUMAN });

    const { closed, left } = await settle();

    expect(closed).toEqual([]);
    expect(left[0]?.reason).toBe(`${HUMAN} opened it again after #11 was closed`);
    expect(issue().state).toBe("open");
  });
});

describe("an issue that carries the mark of the bridge, and that it did not open", () => {
  it("is left open, and the run says why", async () => {
    issue().author = HUMAN;
    closePull();

    expect(await settle()).toEqual({ closed: [], reopened: [], left: [] });
    expect(issue().state).toBe("open");
    expect(history).toEqual([]);
    expect(said).toEqual([
      `left #14 alone: it names ${FILE}, which is not on main, but the bridge did not open it`,
    ]);
  });

  it("is left open when its author is unknown", async () => {
    issue().author = undefined;
    closePull();

    expect((await settle()).closed).toEqual([]);
  });

  it("is left open when the bridge's account only quotes the mark", async () => {
    issue().body += "\nand more text";
    closePull();

    expect((await settle()).closed).toEqual([]);
  });

  it("is not spoken of while a pull request carries the record", async () => {
    issue().author = HUMAN;

    await settle();
    expect(said).toEqual([]);
  });

  it("does not keep the bridge's own from being closed", async () => {
    issues.push({ ...issue(), number: 15, author: HUMAN });
    closePull();

    expect((await settle()).closed).toEqual([14]);
  });

  it("is not opened again, even closed by the bridge before it looked at who wrote it", async () => {
    closePull();
    await settle();
    issue().author = HUMAN;
    reopenPull();

    expect((await settle()).reopened).toEqual([]);
    expect(issue().state).toBe("closed");
  });
});

describe("a fix that comes back", () => {
  const abandon = async () => {
    closePull();
    await settle();
    said = [];
  };

  it("has the issue the bridge closed opened again, with a comment", async () => {
    await abandon();
    reopenPull();

    expect(await settle()).toEqual({ closed: [], reopened: [14], left: [] });
    expect(issue().state).toBe("open");
    expect(comments()[1]).toStartWith(
      "#11 brings this fix back, so the bridge opens this issue again.\n",
    );
    expect(said).toEqual([`reopened #14: the open pull request #11 brings ${FILE} back`]);
  });

  it("has it opened again for another pull request that closes it", async () => {
    await abandon();
    pulls.push(pull({ number: 17, branch: "fix/app/a-again" }));

    expect((await settle({ only: "reopen" })).reopened).toEqual([14]);
    expect(comments()[1]).toStartWith("#17 brings this fix back");
  });

  it("is closed again, and says so again, when that pull request is closed too", async () => {
    await abandon();
    reopenPull();
    await settle();
    closePull();

    expect((await settle()).closed).toEqual([14]);
    expect(comments()).toHaveLength(3);
  });

  it("is not opened again for a branch of the same name that carries another record", async () => {
    await abandon();
    pulls.push(pull({ number: 17, body: "Closes #16\n" }));

    expect((await settle()).reopened).toEqual([]);
  });

  it("is not opened again for a pull request from a fork", async () => {
    await abandon();
    pulls.push(pull({ number: 17, own: false }));

    expect((await settle()).reopened).toEqual([]);
  });
});

describe("an issue somebody else closed", () => {
  it("stays closed when a human closed it", async () => {
    setIssue({ state: "closed", actor: HUMAN });

    expect(await settle()).toEqual({ closed: [], reopened: [], left: [] });
    expect(issue().state).toBe("closed");
    expect(comments()).toEqual([]);
  });

  it("stays closed when a human closed it after the bridge had opened it again", async () => {
    closePull();
    await settle();
    reopenPull();
    await settle();
    setIssue({ state: "closed", actor: HUMAN });

    expect((await settle()).reopened).toEqual([]);
  });

  // actions/stale closes under the same account as the bridge.
  it("stays closed when another robot closed it under the same account", async () => {
    setIssue({ state: "closed", actor: BRIDGE });

    expect((await settle()).reopened).toEqual([]);
  });

  // The action takes a token: with one of a person's, that person's own closings carry the same
  // name as the bridge's.
  it("stays closed when the person whose token the bridge uses closed it", async () => {
    account = HUMAN;
    issue().author = HUMAN;
    closePull();
    await settle();
    reopenPull();
    await settle();
    setIssue({ state: "closed", actor: HUMAN });

    expect((await settle()).reopened).toEqual([]);
  });

  it("stays closed when a human closed it before the run that had commented could", async () => {
    closePull();
    await settle();
    history = history.filter((event) => event.kind === "commented");
    setIssue({ state: "closed", actor: HUMAN });
    reopenPull();

    expect((await settle()).reopened).toEqual([]);
  });

  it("stays closed when a human closed it after quoting the bridge", async () => {
    closePull();
    await settle();
    const quoted = (comments()[0] as string).replace(/^/gm, "> ");
    history = [{ kind: "commented", actor: HUMAN, at: now(), body: quoted }];
    setIssue({ state: "closed", actor: HUMAN });
    reopenPull();

    expect((await settle()).reopened).toEqual([]);
  });
});

describe("the reopening a fix's own pull request asks for", () => {
  it("closes nothing", async () => {
    closePull();

    expect(await settle({ only: "reopen" })).toEqual({ closed: [], reopened: [], left: [] });
    expect(issue().state).toBe("open");
  });
});
