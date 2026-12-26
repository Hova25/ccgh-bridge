import { commitCommand } from "./commit";
import type { Context, HookInput } from "./context";

export const isFirstCommit = ({ input, context }: { input: HookInput; context: Context }) =>
  commitCommand.test(input?.tool_input?.command ?? "") && !context.hasCommits();

// A name may hold a line break or a mark that reorders the text: the human must read the message
// as it is, not as a name would have it.
export const visible = (name: string): string =>
  name.replace(
    /[\p{C}\p{Zl}\p{Zp}]/gu,
    (character) => `\\u{${(character.codePointAt(0) as number).toString(16)}}`,
  );
