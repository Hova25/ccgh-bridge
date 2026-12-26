import { commitCommand } from "./commit";
import type { Context, HookInput } from "./context";

export const isFirstCommit = ({ input, context }: { input: HookInput; context: Context }) =>
  commitCommand.test(input?.tool_input?.command ?? "") && !context.hasCommits();
