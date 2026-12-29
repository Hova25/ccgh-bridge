import type { ParsedEntry } from "../model/validate";
import type { RemoteIssue } from "./github";
import { fileFromMarker } from "./render";

// The bridge ends every body with its mark. Quoted by a person, it is rarely the last line; and
// anyone can open an issue that carries it, which is why its author counts as well.
export const openedByBridge = ({
  issue,
  account,
}: {
  issue: RemoteIssue;
  account: string;
}): boolean => {
  const lastLine = issue.body.trimEnd().split("\n").at(-1) ?? "";
  const file = fileFromMarker(lastLine);

  return issue.author === account && file !== null && file === fileFromMarker(issue.body);
};

export type LeftAlone = { issue: number; file: string };

// An issue whose number an entry carries is not a stranger's, whoever opened it: the bridge may
// have written with another account when it did.
export const issuesLeftAlone = ({
  issues,
  entries,
  account,
  concerns,
}: {
  issues: RemoteIssue[];
  entries: ParsedEntry[];
  account: string;
  concerns: (file: string) => boolean;
}): LeftAlone[] => {
  const carried = new Set(entries.map((entry) => entry.data.issue));

  return issues
    .filter((issue) => !carried.has(issue.number) && !openedByBridge({ issue, account }))
    .map((issue) => ({ issue: issue.number, file: fileFromMarker(issue.body) }))
    .filter((item): item is LeftAlone => item.file !== null && concerns(item.file));
};

export const leftAloneLine = ({ issue, file }: LeftAlone): string =>
  `left #${issue} alone: it names ${file}, but the bridge did not open it`;
