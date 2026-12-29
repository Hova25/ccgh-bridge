import { DATED_PREFIX } from "../model/schemas";
import type { ParsedEntry } from "../model/validate";
import type { RemoteState } from "./github";

import { openedByBridge } from "./own-issues";
import { fileFromMarker } from "./render";

const MARKER = "generated-from:";

export type PlannedFixIssue = {
  file: string;
  title: string;
  body: string;
  domain: string;
};

const firstParagraph = (body: string): string => {
  const afterHeading = body.replace(/^[\s\S]*?^#\s+.+$/m, "").trimStart();
  const [paragraph = ""] = afterHeading.split(/\n\s*\n/);

  return paragraph.trim();
};

const fixes = (entries: ParsedEntry[]): ParsedEntry[] =>
  entries.filter((entry) => entry.location.kind === "fix");

const generatedFiles = ({
  remote,
  account,
}: {
  remote: RemoteState;
  account: string;
}): Set<string> =>
  new Set(
    remote.issues
      .filter((issue) => openedByBridge({ issue, account }))
      .map((issue) => fileFromMarker(issue.body))
      .filter((file): file is string => file !== null),
  );

export const planFixIssues = ({
  entries,
  remote,
  account,
  arriving,
  pullRequest,
}: {
  entries: ParsedEntry[];
  remote: RemoteState;
  account: string;
  arriving: Set<string>;
  pullRequest: number;
}): PlannedFixIssue[] => {
  const already = generatedFiles({ remote, account });
  const where =
    pullRequest > 0
      ? `under review in #${pullRequest}`
      : "waiting for the pull request that carries it";

  return fixes(entries)
    .filter((entry) => arriving.has(entry.location.file))
    .filter((entry) => entry.data.issue === null && !already.has(entry.location.file))
    .map((entry) => ({
      file: entry.location.file,
      title: entry.data.title as string,
      domain: entry.location.domain,
      body: [
        firstParagraph(entry.body),
        "",
        "---",
        `A fix in \`${entry.location.domain}\`, recorded at \`${entry.location.file}\`, ${where}.`,
        `<!-- ${MARKER} ${entry.location.file} -->`,
      ].join("\n"),
    }));
};

export type FixIssue = { issue: number; file: string; state: "open" | "closed" };

export const issuesOfFixes = (remote: RemoteState): FixIssue[] =>
  remote.issues
    .map((issue) => ({
      issue: issue.number,
      file: fileFromMarker(issue.body) ?? "",
      state: issue.state,
    }))
    .filter((item) => /^[a-z0-9-]+\/fixes\//.test(item.file));

export const abandonedFixIssues = ({
  present,
  remote,
  underReview,
}: {
  present: Set<string>;
  remote: RemoteState;
  underReview: Set<string>;
}): Array<{ issue: number; file: string }> =>
  // A record missing from main is abandoned only when no open pull request is still carrying
  // it there: every fix under review has its issue before its record lands.
  issuesOfFixes(remote)
    .filter((item) => item.state === "open" && !present.has(item.file))
    .filter((item) => !underReview.has(branchForFix(item.file)))
    .map(({ issue, file }) => ({ issue, file }));

export const issuesArriving = ({
  entries,
  arriving,
}: {
  entries: ParsedEntry[];
  arriving: Set<string>;
}): number[] =>
  fixes(entries)
    .filter((entry) => arriving.has(entry.location.file))
    .map((entry) => entry.data.issue)
    .filter((issue): issue is number => typeof issue === "number");

const CLOSING = /^Closes #\d+$/m;

export const bodyClosing = ({
  body,
  issues,
}: {
  body: string;
  issues: number[];
}): string | null => {
  const missing = issues.filter((issue) => !new RegExp(`^Closes #${issue}$`, "m").test(body));

  if (missing.length === 0) return null;

  const lines = missing.map((issue) => `Closes #${issue}`);

  return CLOSING.test(body)
    ? `${body.trimEnd()}\n${lines.join("\n")}\n`
    : `${body.trimEnd()}\n\n${lines.join("\n")}\n`;
};

export const branchForFix = (file: string): string => {
  const [domain = "", , name = ""] = file.split("/");

  return `fix/${domain}/${name.replace(/\.md$/, "").replace(new RegExp(`^${DATED_PREFIX}-`), "")}`;
};

export const fixesMissingTheirPullRequest = ({
  entries,
}: {
  entries: ParsedEntry[];
}): Array<{ file: string; branch: string }> =>
  fixes(entries)
    .filter((entry) => entry.data.pr === null || entry.data.pr === undefined)
    .map((entry) => ({
      file: entry.location.file,
      branch: branchForFix(entry.location.file),
    }));
