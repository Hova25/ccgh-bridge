import { isAbsolute, relative, sep } from "node:path";
import type { Context, Decide } from "../context";
import { ecosystems } from "../ecosystems";

// A deleting command, and what its line gives it. The command is read whatever its capitals; the path
// is for each ecosystem to recognise.
const deletion = /\b(?:rm|del|erase|ri|remove-item)\b([^\n]*)/gi;
// The harness is whatever decides how the assistant behaves: the session's own configuration
// and, in a repository that carries the plugin, the plugin itself.
const harness = [".claude/", ".claude-plugin/", "hooks/", "skills/"];

// Claude Code sends absolute paths, and the harness prefixes only mean something from the
// repository root: matching them anywhere in the path would also catch `src/hooks/`.
const fromRepository = ({ file, context }: { file: string; context: Context }) =>
  isAbsolute(file) ? relative(context.repository(), file).split(sep).join("/") : file;

const writes = ({
  what,
  file,
  text,
}: {
  what: "dependencies" | "disabledTests";
  file: string;
  text: string;
}): boolean =>
  ecosystems.some((ecosystem) =>
    ecosystem[what].some((written) => written.file.test(file) && written.text.test(text)),
  );

const deletesATest = (command: string): boolean =>
  [...command.matchAll(deletion)].some(([, rest = ""]) =>
    ecosystems.some(({ testFile }) => testFile.test(rest)),
  );

export const decide: Decide = ({ input, context }) => {
  const {
    file_path: absolute = "",
    new_string: newString,
    content,
    command = "",
  } = input?.tool_input ?? {};
  const file = fromRepository({ file: absolute, context });
  const text = content ?? newString ?? "";

  if (deletesATest(command)) {
    return "This deletes a test file. Confirm the decision before it happens.";
  }

  if (writes({ what: "dependencies", file, text })) {
    return "This adds or changes a dependency. Confirm the decision before it happens.";
  }

  // A file not there yet has only the name it was given, and Windows and macOS read claude.md as
  // CLAUDE.md.
  const named = file.toLowerCase();

  if (harness.some((prefix) => named.startsWith(prefix)) || named.endsWith("claude.md")) {
    return "This changes the harness itself. Confirm the decision before it happens.";
  }

  if (writes({ what: "disabledTests", file, text })) {
    return "This disables a test. Confirm the decision before it happens.";
  }

  return null;
};
