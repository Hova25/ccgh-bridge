import { visible } from "../../src/visible";
import type { Decide } from "../context";
import { isFirstCommit } from "../first-commit";

const listed = 40;

export const decide: Decide = ({ input, context }) => {
  if (!isFirstCommit({ input, context })) return null;

  const files = context.stagedFiles();
  const hidden = files.length - listed;
  const count = files.length === 1 ? "1 file" : `${files.length} files`;

  return [
    `This is the first commit of this repository, on ${visible(context.currentBranch())}. No pull request will show it.`,
    files.length === 0 ? "It records no file." : `It records ${count}:`,
    ...files.slice(0, listed).map((file) => `  ${visible(file)}`),
    ...(hidden > 0 ? [`  and ${hidden} more, which git diff --cached --name-only lists`] : []),
    "Confirm it before it happens.",
  ].join("\n");
};
