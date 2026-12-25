import { answerOf, type Run, shellRun } from "./default-branch";

const onOneLine = (name: string | undefined): string => (name ?? "").replace(/\s+/g, " ").trim();

// Who is typing, for the records. Git first, because it is the name their commits already carry;
// then the session's, which Windows calls USERNAME and the others USER. It says who, and proves
// nothing: anyone can set any of the three.
export const identity = ({
  repository,
  run = shellRun,
  env = process.env,
}: {
  repository: string;
  run?: Run;
  env?: Record<string, string | undefined>;
}): string => {
  const signed = answerOf({
    run,
    input: { command: "git", args: ["config", "--get", "user.name"], cwd: repository },
  });

  return [signed, env.USERNAME, env.USER].map(onOneLine).find(Boolean) ?? "unknown";
};
