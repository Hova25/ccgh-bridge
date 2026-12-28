import { commitCommand } from "../commit";
import type { Decide } from "../context";
import { commandText, readCommits } from "../read-commits";
import { withoutHeredocBodies } from "../shell-words";
import { isText } from "../staged-text";

export const decide: Decide = ({ input, context }) => {
  const text = commandText(input);
  const { commits, readable } = readCommits(text);
  // The pattern the other rules use, and the one that resolves the commit's directory.
  const named = commitCommand.test(input?.tool_input?.command ?? "");

  if (commits === 0 && !named) return null;

  const commands = context.configuration().check ?? [];

  // An unconfigured repository gets no checks rather than somebody else's.
  if (commands.length === 0) return null;

  // The index before the command runs is all a hook can read. When the command may stage more,
  // commits where the directory resolution does not follow, or holds a commit the reading cannot
  // find, such as one in a PowerShell script block, check runs on everything. A heredoc's body is
  // a message, not a command.
  const unread = commits === 0 && commitCommand.test(withoutHeredocBodies(text));
  const known = (commits === 0 && !unread) || (readable && commits === 1 && named);

  if (known) {
    const changes = context.stagedChanges();

    if (changes.every((file) => isText({ file, content: context.content() }))) return null;
  }

  const failures = context.check();

  if (failures.length === 0) return null;

  return [
    "Refusing to commit files that fail the checks:",
    "",
    failures,
    "",
    `Ran: ${commands.join(", ")}. Fix what they report, or change them in ccgh.json.`,
  ].join("\n");
};
