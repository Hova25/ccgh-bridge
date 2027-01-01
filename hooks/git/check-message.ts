import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { faultsIn, isLeftAlone, refusalOf } from "../judged-message";
import { shell } from "../shell";

// What `git commit --verbose` shows under this line never reaches the commit.
const scissors = /^\S+ -+ >8 -+$/m;

// The file git hands over still holds the comments an editor shows.
const withoutComments = (text: string): string =>
  execFileSync("git", ["stripspace", "--strip-comments"], {
    input: text.split(scissors)[0] ?? "",
    encoding: "utf8",
  });

// The same judgement as Claude's hook, on everyone's commits. Null when the message is accepted.
export const checkMessage = ({
  directory,
  file,
}: {
  directory: string;
  file: string;
}): string | null => {
  const context = shell({ directory });

  if (isLeftAlone(context)) return null;

  const faults = faultsIn({
    text: withoutComments(readFileSync(file, "utf8")),
    changed: context.stagedChanges(),
    context,
  });

  return faults.length > 0 ? refusalOf({ faults }) : null;
};

if (import.meta.main) {
  const refusal = checkMessage({ directory: process.cwd(), file: process.argv[2] ?? "" });

  if (refusal) {
    console.error(refusal);
    process.exitCode = 1;
  }
}
