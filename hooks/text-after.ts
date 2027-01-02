import type { HookInput } from "./context";

type Call = NonNullable<HookInput["tool_input"]>;

const withUnixLines = (text: string): string => text.replaceAll("\r\n", "\n");

// What the file will hold once Claude Code has run the call, or null when that cannot be told. Edit
// matches a file whatever ends its lines. The new text goes through a function, because a
// replacement given as a string has signs of its own, such as $&.
export const textAfter = ({ call, before }: { call: Call; before: string }): string | null => {
  if (call.content !== undefined) return call.content;

  const text = withUnixLines(before);
  const from = withUnixLines(call.old_string ?? "");
  const to = () => call.new_string ?? "";

  if (from === "") return text === "" ? to() : null;
  if (!text.includes(from)) return null;

  return call.replace_all ? text.replaceAll(from, to) : text.replace(from, to);
};
