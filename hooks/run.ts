#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { messageOf } from "../src/errors";
import { commitCommand, commitDirectory, missingDirectory } from "./commit";
import type { Decide, HookInput } from "./context";
import { decide as checkStagedFiles } from "./rules/check-staged-files";
import { decide as enforceIterationIsolation } from "./rules/enforce-iteration-isolation";
import { decide as enforceLanguage } from "./rules/enforce-language";
import { decide as protectGeneratedFrontmatter } from "./rules/protect-generated-frontmatter";
import { decide as protectMainBranch } from "./rules/protect-main-branch";
import { decide as refuseBashWritesToContent } from "./rules/refuse-bash-writes-to-content";
import { decide as refuseHookBypass } from "./rules/refuse-hook-bypass";
import { decide as requireAHome } from "./rules/require-a-home";
import { decide as requireDecisionNotice } from "./rules/require-decision-notice";
import { project, shell } from "./shell";
import { namesOf } from "./written-file";

const rules: Record<string, Decide> = {
  "check-staged-files": checkStagedFiles,
  "enforce-iteration-isolation": enforceIterationIsolation,
  "enforce-language": enforceLanguage,
  "protect-generated-frontmatter": protectGeneratedFrontmatter,
  "protect-main-branch": protectMainBranch,
  "refuse-bash-writes-to-content": refuseBashWritesToContent,
  "refuse-hook-bypass": refuseHookBypass,
  "require-a-home": requireAHome,
  "require-decision-notice": requireDecisionNotice,
};

// This one raises the question rather than answering it: the work is legitimate, the decision
// is the human's. Every other rule refuses outright.
const asks = new Set(["require-decision-notice"]);

const readInput = async (): Promise<HookInput> => {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);

  const input: HookInput = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  const file = input.tool_input?.file_path;

  // On Windows the path arrives with backslashes, and every rule matches forward-slash
  // prefixes: left alone, each of them would silently allow what it exists to refuse.
  if (input.tool_input && typeof file === "string") {
    input.tool_input.file_path = file.replaceAll("\\", "/");
  }

  return input;
};

// A rule compares one path with the root of one repository. A file can go by several names, and the
// session may be open in another repository than the file's: the rule is asked about each name.
const placesOf = ({ input, directory }: { input: HookInput; directory: string }) => {
  const file = input.tool_input?.file_path;

  if (typeof file !== "string" || file === "") return [{ input, directory }];

  return namesOf({ file, cwd: directory }).map((name) => ({
    input: { ...input, tool_input: { ...input.tool_input, file_path: name.file } },
    directory: name.directory,
  }));
};

const refuse = (reason: string): never => {
  process.stderr.write(`${reason}\n`);
  process.exit(2);
};

const [name] = process.argv.slice(2);
const decide = name ? rules[name] : undefined;

// A hook that fails open is worse than no hook, because it is believed.
if (!decide) refuse(`hook: no rule named ${name ?? "<nothing>"}`);

let verdict: string | null = null;

try {
  const input = await readInput();
  const command = input.tool_input?.command ?? "";
  const directory = commitDirectory({ command, cwd: input.cwd ?? project() });

  // Every rule asks git about a commit's directory, and git cannot start in one not there yet.
  if (commitCommand.test(command) && !existsSync(directory)) refuse(missingDirectory(directory));

  for (const place of placesOf({ input, directory })) {
    verdict ??= (decide as Decide)({
      input: place.input,
      context: shell({ directory: place.directory }),
    });
  }
} catch (error) {
  refuse(`hook failed: ${messageOf(error)}`);
}

if (verdict && asks.has(name as string)) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: verdict,
      },
    }),
  );
  process.exit(0);
}

if (verdict) refuse(verdict);

process.exit(0);
