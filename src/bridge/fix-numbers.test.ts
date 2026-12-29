import { beforeEach, describe, expect, it } from "bun:test";
import type { ParsedEntry } from "../model/validate";
import { planFixNumbers, recordsToNumber } from "./fix-numbers";
import type { GitHubClient, PullRequest, RemoteIssue } from "./github";

const FILE = "app/fixes/2026-12-28-2009-a.md";
const PATH = `docs/x/${FILE}`;
const BOT = "github-actions[bot]";
const MARK = `<!-- generated-from: ${FILE} -->`;

let account: string;
let open: Array<{ number: number; own?: boolean; files?: string[] }>;
let said: string[];

const record = ({
  issue = null,
  pr = null,
}: {
  issue?: number | null;
  pr?: number | null;
} = {}): ParsedEntry => ({
  location: { kind: "fix", domain: "app", iteration: null, reference: null, file: FILE },
  data: { title: "A", date: new Date("2026-12-28"), issue, pr },
  body: "# A\n\nWhat was wrong.",
});

const opened = ({
  number,
  author = BOT,
  body = `Text\n${MARK}`,
}: {
  number: number;
  author?: string;
  body?: string;
}): RemoteIssue => ({ number, title: "A", state: "open", author, body });

const client = {
  account: async () => account,
  pullRequests: async () =>
    open.map(({ number, own = true }) => ({ number, own }) as unknown as PullRequest),
  filesOf: async (number: number) =>
    open.find((one) => one.number === number)?.files ?? [PATH, "src/a.ts"],
} as unknown as GitHubClient;

const plan = ({
  entry,
  issues = [],
  creating = [],
}: {
  entry: ParsedEntry;
  issues?: RemoteIssue[];
  creating?: string[];
}) =>
  planFixNumbers({
    client,
    content: "docs/x",
    records: [entry],
    remote: { issues, milestones: [] },
    creating: new Set(creating),
    pullRequest: 12,
    say: (line) => said.push(line),
  });

beforeEach(() => {
  account = BOT;
  open = [{ number: 12 }];
  said = [];
});

describe("planFixNumbers, for the issue of a record", () => {
  it("finds the one the bridge opened, whatever its title", async () => {
    const issues = [{ ...opened({ number: 14 }), title: "Renamed since" }];

    expect(await plan({ entry: record(), issues })).toEqual([{ file: FILE, issue: 14, pr: 12 }]);
    expect(said).toEqual([]);
  });

  it("never takes one for its title alone", async () => {
    const issues = [opened({ number: 14, body: "The same title." })];

    expect(await plan({ entry: record(), issues })).toEqual([]);
  });

  it("writes nothing when the only one was written by somebody else", async () => {
    const issues = [opened({ number: 14, author: "somebody" })];

    expect(await plan({ entry: record(), issues })).toEqual([]);
    expect(said).toEqual([
      `nothing is written in ${FILE}: no issue the bridge opened for it was found, only #14`,
    ]);
  });

  it("writes nothing when the author is unknown", async () => {
    const issues = [{ ...opened({ number: 14 }), author: undefined }];

    expect(await plan({ entry: record(), issues })).toEqual([]);
  });

  it("writes nothing when the mark is only quoted", async () => {
    const issues = [opened({ number: 14, body: `Text\n${MARK}\nand more text` })];

    expect(await plan({ entry: record(), issues })).toEqual([]);
  });

  it("prefers its own to one written by somebody else", async () => {
    const issues = [opened({ number: 14 }), opened({ number: 15, author: "somebody" })];

    expect(await plan({ entry: record(), issues })).toMatchObject([{ issue: 14 }]);
  });

  it("knows its own when it writes with a person's token", async () => {
    account = "maintainer";

    const issues = [opened({ number: 14, author: "maintainer" })];

    expect(await plan({ entry: record(), issues })).toMatchObject([{ issue: 14 }]);
  });
});

describe("planFixNumbers, for the pull request of a record", () => {
  it("does not count a fork, nor a pull request that carries another record", async () => {
    open = [{ number: 9, own: false }, { number: 10, files: ["README.md"] }, { number: 12 }];

    expect(await plan({ entry: record({ issue: 14, pr: 11 }) })).toEqual([{ file: FILE, pr: 12 }]);
  });

  it("chooses none of two for a record whose issue is about to be created", async () => {
    open = [{ number: 11 }, { number: 12 }];

    expect(await plan({ entry: record(), creating: [FILE] })).toEqual([{ file: FILE }]);
    expect(said[0]).toContain("the open pull requests #11 and #12 both carry it");
  });

  it("names them all when there are more", async () => {
    open = [{ number: 13 }, { number: 11 }, { number: 12 }];

    await plan({ entry: record({ issue: 14, pr: 11 }) });

    expect(said[0]).toContain("the open pull requests #11, #12 and #13 all carry it");
  });
});

describe("recordsToNumber", () => {
  const waiting = ({ entry, arriving = [FILE] }: { entry: ParsedEntry; arriving?: string[] }) =>
    recordsToNumber({
      entries: [entry],
      arriving: new Set(arriving),
      pullRequest: 12,
      landed: () => new Set(),
    });

  it("leaves a record the pull request does not add", () => {
    expect(waiting({ entry: record({ issue: 14, pr: 11 }), arriving: [] })).toEqual([]);
  });

  it("leaves a record that already has the numbers of today", () => {
    expect(waiting({ entry: record({ issue: 14, pr: 12 }) })).toEqual([]);
    expect(waiting({ entry: record({ issue: null, pr: 12 }) })).toHaveLength(1);
  });
});
