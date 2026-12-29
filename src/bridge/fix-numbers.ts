import type { ParsedEntry } from "../model/validate";
import type { GitHubClient, RemoteIssue, RemoteState } from "./github";
import { fileFromMarker } from "./render";

export type FixNumbers = { file: string; issue?: number; pr?: number };

const list = (numbers: number[]): string => {
  const names = numbers.map((number) => `#${number}`);

  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};

// The bridge ends every body with its mark. Quoted by a person, it is rarely the last line; and
// anyone can open an issue that carries it, which is why its author counts as well.
const endsWithMarkOf = ({ issue, file }: { issue: RemoteIssue; file: string }): boolean =>
  fileFromMarker(issue.body.trimEnd().split("\n").at(-1) ?? "") === file;

const issueOf = async ({
  client,
  remote,
  file,
}: {
  client: GitHubClient;
  remote: RemoteState;
  file: string;
}): Promise<{ issue: number } | { reason: string }> => {
  const account = await client.account();
  const naming = remote.issues.filter((issue) => fileFromMarker(issue.body) === file);
  const own = naming.filter((issue) => issue.author === account && endsWithMarkOf({ issue, file }));
  const [only] = own;

  if (only && own.length === 1) return { issue: only.number };

  return {
    reason: only
      ? `the bridge opened several issues for it, ${list(own.map(({ number }) => number))}`
      : `no issue the bridge opened for it was found, only ${list(naming.map(({ number }) => number))}`,
  };
};

const pullRequestsCarrying = async ({
  client,
  path,
  pullRequest,
}: {
  client: GitHubClient;
  path: string;
  pullRequest: number;
}): Promise<number[]> => {
  const others = (await client.pullRequests("open")).filter(
    (pull) => pull.own && pull.number !== pullRequest,
  );
  const carrying = [pullRequest];

  for (const { number } of others) {
    if ((await client.filesOf(number)).includes(path)) carrying.push(number);
  }

  return carrying.toSorted((a, b) => a - b);
};

// The records this pull request adds and the base branch does not have, whose numbers are not
// those of today: a branch may carry the numbers of a pull request that was given up, or none
// when it was cut before the bridge wrote them.
export const recordsToNumber = ({
  entries,
  arriving,
  pullRequest,
  landed,
}: {
  entries: ParsedEntry[];
  arriving: Set<string>;
  pullRequest: number;
  landed: () => Set<string>;
}): ParsedEntry[] => {
  const waiting = entries
    .filter((entry) => entry.location.kind === "fix" && arriving.has(entry.location.file))
    .filter((entry) => typeof entry.data.issue !== "number" || entry.data.pr !== pullRequest);

  if (waiting.length === 0) return [];

  const already = landed();

  return waiting.filter((entry) => !already.has(entry.location.file));
};

export const planFixNumbers = async ({
  client,
  content,
  records,
  remote,
  creating,
  pullRequest,
  say,
}: {
  client: GitHubClient;
  content: string;
  records: ParsedEntry[];
  remote: RemoteState;
  // The records whose issue this run is about to create.
  creating: Set<string>;
  pullRequest: number;
  say: (line: string) => void;
}): Promise<FixNumbers[]> => {
  const planned: FixNumbers[] = [];

  for (const { location, data } of records) {
    const { file } = location;
    const numbers: FixNumbers = { file };

    if (typeof data.issue !== "number" && !creating.has(file)) {
      const found = await issueOf({ client, remote, file });

      if ("reason" in found) {
        say(`nothing is written in ${file}: ${found.reason}`);
        continue;
      }

      numbers.issue = found.issue;
    }

    if (data.pr !== pullRequest) {
      const carrying = await pullRequestsCarrying({
        client,
        path: `${content}/${file}`,
        pullRequest,
      });

      if (carrying.length === 1) numbers.pr = pullRequest;
      else {
        say(
          `${file} keeps its pr as it is: the open pull requests ${list(carrying)} ${carrying.length === 2 ? "both" : "all"} carry it. Run this workflow again once a single one is left`,
        );
      }
    }

    planned.push(numbers);
  }

  return planned;
};
