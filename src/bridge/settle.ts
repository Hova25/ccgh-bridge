import { closingIssues } from "./completion";
import { abandonedFixIssues, branchForFix, type FixIssue, issuesOfFixes } from "./fixes";
import type { GitHubClient, IssueEvent, PullRequest } from "./github";
import type { shell } from "./iteration-branch";
import { openedByBridge } from "./own-issues";

export type LeftIssue = { issue: number; file: string; reason: string };

export type Settled = { closed: number[]; reopened: number[]; left: LeftIssue[] };

type Turn = "closed" | "reopened";

const markOf = (turn: Turn): string => `<!-- ccgh-bridge: ${turn} -->`;

const closingComment = (pull: number): string =>
  `The pull request of this fix, #${pull}, was closed without being merged, so the bridge closes this issue. It opens it again if a pull request brings the fix back.\n\n${markOf("closed")}`;

const reopeningComment = (pull: number): string =>
  `#${pull} brings this fix back, so the bridge opens this issue again.\n\n${markOf("reopened")}`;

const opposite = (turn: Turn): Turn => (turn === "closed" ? "reopened" : "closed");

const lastOf = ({ history, turn }: { history: IssueEvent[]; turn: Turn }): IssueEvent | undefined =>
  history.findLast((event) => event.kind === turn);

// The mark has a line of its own at the end of what the bridge writes. Quoted by a person, it is
// no longer at the start of one.
const commentsOf = ({ history, turn }: { history: IssueEvent[]; turn: Turn }): IssueEvent[] =>
  history
    .slice(history.findLastIndex((event) => event.kind === opposite(turn)) + 1)
    .filter((event) => event.kind === "commented")
    .filter((event) => event.body.trimEnd().split("\n").at(-1) === markOf(turn));

// The account alone proves nothing: actions/stale closes under the same one, and the action
// accepts a person's token. The comment alone proves nothing either: a person may have closed the
// issue after it.
const doneByBridge = ({ history, turn }: { history: IssueEvent[]; turn: Turn }): boolean => {
  const actor = lastOf({ history, turn })?.actor;

  return Boolean(actor) && commentsOf({ history, turn }).some((event) => event.actor === actor);
};

const whoKeepsItOpen = ({
  history,
  pull,
}: {
  history: IssueEvent[];
  pull: PullRequest;
}): string | null => {
  const reopening = lastOf({ history, turn: "reopened" });

  if (!reopening || (pull.closedAt ?? "") > reopening.at) return null;

  return doneByBridge({ history, turn: "reopened" }) ? null : reopening.actor || "somebody";
};

const closes = ({ pull, issue }: { pull: PullRequest; issue: number }): boolean =>
  closingIssues({ body: pull.body }).includes(issue);

const lastPullRequest = ({
  pulls,
  item,
}: {
  pulls: PullRequest[];
  item: { issue: number; file: string };
}): PullRequest | undefined => {
  const own = pulls.filter((pull) => pull.own);
  const naming = own.filter((pull) => closes({ pull, issue: item.issue }));
  const found =
    naming.length > 0 ? naming : own.filter((pull) => pull.branch === branchForFix(item.file));

  return found.toSorted((a, b) => (a.closedAt ?? "").localeCompare(b.closedAt ?? "")).at(-1);
};

// The base branch itself, not the files at hand: when a pull request closes, GitHub checks out
// what merging it would have given, which carries the record of a fix that never landed.
export const recordsOnBase = ({
  content,
  base,
  run,
}: {
  content: string;
  base: string;
  run: typeof shell;
}): Set<string> =>
  new Set(
    run({
      command: "git",
      args: ["ls-tree", "-r", "-z", "--name-only", `origin/${base}`, "--", content],
    })
      .split("\0")
      .filter((file) => file.startsWith(`${content}/`))
      .map((file) => file.slice(content.length + 1)),
  );

// Judged from what GitHub says now, never from the event that started the run: several pull
// requests closed together leave a single run in the queue, and the others are cancelled.
export const settleFixIssues = async ({
  client,
  content,
  base,
  dryRun,
  run,
  say,
  only,
}: {
  client: GitHubClient;
  content: string;
  base: string;
  dryRun: boolean;
  run: typeof shell;
  say: (line: string) => void;
  only?: "reopen";
}): Promise<Settled> => {
  const settled: Settled = { closed: [], reopened: [], left: [] };
  const remote = await client.readState("");

  if (issuesOfFixes(remote).length === 0) return settled;

  const present = recordsOnBase({ content, base, run });
  const named = issuesOfFixes(remote).filter((item) => !present.has(item.file));

  if (named.length === 0) return settled;

  const account = await client.account();
  const own = new Set(
    remote.issues
      .filter((issue) => openedByBridge({ issue, account }))
      .map((issue) => issue.number),
  );
  const away = named.filter((item) => own.has(item.issue));
  const open = await client.pullRequests("open");

  // The comment comes first: a run stopped between the two leaves an issue the next one finishes,
  // where the other order would leave one closed that nothing says the bridge closed.
  const turnTo = async ({
    turn,
    item,
    body,
    history,
  }: {
    turn: Turn;
    item: { issue: number };
    body: string;
    history: IssueEvent[];
  }) => {
    if (commentsOf({ history, turn }).length === 0) {
      await client.comment({ number: item.issue, body });
    }

    if (turn === "closed") await client.closeIssue(item.issue);
    else await client.reopenIssue(item.issue);
  };

  const reopen = async (item: FixIssue) => {
    const pull = open.find((one) => one.own && closes({ pull: one, issue: item.issue }));

    if (!pull) return;

    const history = await client.issueHistory(item.issue);

    if (!doneByBridge({ history, turn: "closed" })) return;

    if (!dryRun) {
      await turnTo({ turn: "reopened", item, body: reopeningComment(pull.number), history });
    }

    say(
      `${dryRun ? "would reopen" : "reopened"} #${item.issue}: the open pull request #${pull.number} brings ${item.file} back`,
    );
    settled.reopened.push(item.issue);
  };

  const close = async ({
    item,
    pulls,
  }: {
    item: { issue: number; file: string };
    pulls: PullRequest[];
  }) => {
    const pull = lastPullRequest({ pulls, item });

    if (!pull) {
      settled.left.push({ ...item, reason: "no closed pull request of this fix was found" });

      return;
    }

    if (pull.merged) {
      settled.left.push({ ...item, reason: `its pull request #${pull.number} was merged` });

      return;
    }

    const history = await client.issueHistory(item.issue);
    const keeper = whoKeepsItOpen({ history, pull });

    if (keeper) {
      settled.left.push({
        ...item,
        reason: `${keeper} opened it again after #${pull.number} was closed`,
      });

      return;
    }

    if (!dryRun) {
      await turnTo({ turn: "closed", item, body: closingComment(pull.number), history });
    }

    say(
      `${dryRun ? "would close" : "closed"} #${item.issue}: its pull request #${pull.number} was closed without being merged, and ${item.file} is not on ${base}`,
    );
    settled.closed.push(item.issue);
  };

  for (const item of away.filter((one) => one.state === "closed")) await reopen(item);

  if (only === "reopen") return settled;

  const abandoned = abandonedFixIssues({
    present,
    remote,
    underReview: new Set(open.map((pull) => pull.branch)),
  }).filter((item) => !open.some((pull) => closes({ pull, issue: item.issue })));

  for (const { issue, file } of abandoned.filter((item) => !own.has(item.issue))) {
    say(
      `left #${issue} alone: it names ${file}, which is not on ${base}, but the bridge did not open it`,
    );
  }

  const mine = abandoned.filter((item) => own.has(item.issue));

  if (mine.length === 0) return settled;

  const pulls = await client.pullRequests("closed");

  for (const item of mine) await close({ item, pulls });

  return settled;
};
