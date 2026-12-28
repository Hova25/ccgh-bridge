import { existsSync } from "node:fs";
import { commitCommand, commitDirectory, missingDirectory } from "./commit";
import type { Context, HookInput } from "./context";
import { judge, type Place, remembered, rulesOf, type Verdict } from "./judge";
import { judgedFrom, noRepository } from "./judged-from";
import { project, shell } from "./shell";
import { namesOf } from "./written-file";

const inputOf = (text: string): HookInput => {
  const input: HookInput = JSON.parse(text || "{}");
  const file = input.tool_input?.file_path;

  // On Windows the path arrives with backslashes, and every rule matches forward-slash
  // prefixes: left alone, each of them would silently allow what it exists to refuse.
  if (input.tool_input && typeof file === "string") {
    input.tool_input.file_path = file.replaceAll("\\", "/");
  }

  return input;
};

// A rule compares one path with the root of one repository. A file can go by several names, and the
// session may be open in another repository than the file's: the rules are asked about each name.
// Null when one of them would be asked about no repository at all.
const placesOf = ({
  input,
  directory,
  from,
}: {
  input: HookInput;
  directory: string;
  from: string | null;
}): Place[] | null => {
  const contexts = new Map<string, Context>();
  const contextOf = (at: string): Context => {
    const context = contexts.get(at) ?? remembered(shell({ directory: at }));

    contexts.set(at, context);

    return context;
  };
  const file = input.tool_input?.file_path;

  if (typeof file !== "string" || file === "") {
    return from === null ? null : [{ input, context: contextOf(from) }];
  }

  const places: Place[] = [];

  for (const name of namesOf({ file, cwd: directory })) {
    const at = name.directory === directory ? from : name.directory;

    if (at === null) return null;

    places.push({
      input: { ...input, tool_input: { ...input.tool_input, file_path: name.file } },
      context: contextOf(at),
    });
  }

  return places;
};

export const answer = (text: string): Verdict => {
  const input = inputOf(text);
  const rules = rulesOf.get(input.tool_name ?? "");

  // hooks.json and the table disagree: nothing would be judged, and nobody would know.
  if (!rules) {
    return { kind: "refuse", reason: `hook: no rule for the tool ${input.tool_name ?? "<none>"}` };
  }

  const command = input.tool_input?.command ?? "";
  const directory = commitDirectory({ command, cwd: input.cwd ?? project() });

  const commits = commitCommand.test(command);

  // Every rule asks git about a commit's directory, and git cannot start in one not there yet.
  if (commits && !existsSync(directory)) {
    return { kind: "refuse", reason: missingDirectory(directory) };
  }

  // A commit is judged where it lands, never from anywhere else.
  const from = commits ? directory : judgedFrom({ directory, session: project() });
  const places = placesOf({ input, directory, from });

  if (places === null) return { kind: "refuse", reason: noRepository(directory) };

  return judge({ rules, places });
};
