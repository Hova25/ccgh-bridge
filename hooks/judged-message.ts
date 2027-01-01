import { commitFormat, faultsOf } from "../src/commit-message";
import type { Context } from "./context";

// Where a commit owes no message of ours, whoever makes it.
export const isLeftAlone = (context: Context): boolean =>
  context.configuration().commits?.convention === false ||
  !context.hasCommits() ||
  context.isMerging?.() === true ||
  // Without a content directory there is no record to name, and nothing could satisfy the rule.
  !context.fileExists(`${context.repository()}/${context.content()}`);

export const faultsIn = ({
  text,
  changed,
  context,
}: {
  text: string;
  changed: string[] | null;
  context: Context;
}): string[] =>
  faultsOf({
    message: text,
    content: context.content(),
    changed,
    exists: (file) => context.fileExists(`${context.repository()}/${file}`),
  });

export const refusalOf = ({
  faults,
  advice = [],
}: {
  faults: string[];
  advice?: string[];
}): string =>
  [
    "Refusing this commit message:",
    ...faults.map((fault) => `- ${fault}`),
    "",
    ...advice,
    "The format, where the last line names a record of the content directory:",
    "",
    commitFormat,
    "",
    'A project with a convention of its own sets `"commits": { "convention": false }` in ccgh.json.',
  ].join("\n");
