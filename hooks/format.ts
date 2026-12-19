#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, sep } from "node:path";
import { formatText, formattingOf, type Pipe } from "../src/format";
import { contentRoot, repositoryRoot } from "../src/project";

export type PostToolUseInput = { tool_input?: { file_path?: unknown }; tool_response?: unknown };

export type PostToolUseOutput =
  | { hookSpecificOutput: { hookEventName: "PostToolUse"; additionalContext: string } }
  | { decision: "block"; reason: string };

export const afterWrite = ({
  input,
  pipe,
}: {
  input: PostToolUseInput;
  pipe?: Pipe;
}): PostToolUseOutput | null => {
  const given = input.tool_input?.file_path;

  // A string in place of the tool's result is its error message: nothing was written.
  if (typeof given !== "string" || typeof input.tool_response === "string") return null;

  const file = given.replaceAll("\\", "/");

  if (!existsSync(file)) return null;

  let repository: string;
  let inside: string;

  // The repository is the one holding the file, which is not always the session's: the model
  // writes into worktrees under ../worktrees/.
  try {
    repository = repositoryRoot({ from: dirname(file) });
    inside = relative(contentRoot({ from: repository }), file);
  } catch {
    return null;
  }

  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return null;

  const formatting = formattingOf({ repository });

  if (formatting.status === "off" || formatting.status === "none") return null;

  const shown = relative(repository, file).split(sep).join("/");
  const refuse = (reason: string): PostToolUseOutput => ({
    decision: "block",
    reason: `ccgh could not format ${shown}: ${reason}. It was written as is, and this repository's format check may refuse it.`,
  });

  if (formatting.status === "invalid") return refuse(formatting.reason);

  if (formatting.status === "missing") {
    return refuse(
      `${formatting.names.join(" and ")} configured but not installed; install the repository's dependencies`,
    );
  }

  const text = readFileSync(file, "utf8");
  const result = formatText({
    formatters: formatting.formatters,
    repository,
    path: shown,
    text,
    pipe,
  });

  if (result.status === "failed") return refuse(result.reason);

  if (result.text === text) return null;

  writeFileSync(file, result.text, "utf8");

  return {
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: `ccgh formatted ${shown} with ${result.by.join(" and ")} to match this repository's settings; read it again before editing it.`,
    },
  };
};

const readInput = async (): Promise<PostToolUseInput> => {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);

  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
};

if (import.meta.main) {
  let output: PostToolUseOutput | null;

  // The write has already happened, so a failure here can only be reported, never refused.
  try {
    output = afterWrite({ input: await readInput() });
  } catch (error) {
    output = {
      decision: "block",
      reason: `ccgh could not format the file just written: ${(error as Error).message}`,
    };
  }

  if (output) process.stdout.write(JSON.stringify(output));

  process.exit(0);
}
