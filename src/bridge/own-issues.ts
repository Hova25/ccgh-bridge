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
