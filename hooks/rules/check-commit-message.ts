import { withTrailers } from "../../src/commit-message";
import { type CommitMessage, commitMessagesOf } from "../commit-messages";
import type { Context, Decide } from "../context";
import { faultsIn, isLeftAlone, refusalOf } from "../judged-message";
import { commandText, readCommits } from "../read-commits";

const howToWrite = [
  "Write it in full in the command: `-m` between single quotes, or `-F -` with a heredoc whose delimiter is quoted.",
  "",
];

const textOf = ({
  message,
  context,
}: {
  message: CommitMessage;
  context: Context;
}): { text: string } | { why: string } | null => {
  if (message.kind === "kept") return null;
  if (message.kind === "unreadable") return { why: message.why };
  if (message.kind === "text") return { text: message.text };

  const text = context.textOf?.(message.file) ?? null;

  return text === null
    ? { why: `${message.file} cannot be read before the command runs` }
    : { text: withTrailers({ message: text, trailers: message.trailers }) };
};

export const decide: Decide = ({ input, context }) => {
  const messages = commitMessagesOf(input);

  if (messages.length === 0 || isLeftAlone(context)) return null;
  // The project checks its messages itself, and two rules may contradict each other, unless it says
  // that its hook looks at something else.
  if (
    context.configuration().commits?.convention !== "always" &&
    context.commitMessageHook?.() === "active"
  ) {
    return null;
  }

  const { commits, readable } = readCommits(commandText(input));
  const changed = readable && commits === 1 ? context.stagedChanges() : null;

  for (const message of messages) {
    const read = textOf({ message, context });

    if (read === null) continue;

    if ("why" in read) {
      return refusalOf({ faults: [`It cannot be read: ${read.why}.`], advice: howToWrite });
    }

    const faults = faultsIn({ text: read.text, changed, context });

    if (faults.length > 0) return refusalOf({ faults });
  }

  return null;
};
