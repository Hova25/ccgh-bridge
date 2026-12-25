import type { Finding } from "./commands/doctor";
import { answerOf, type Run } from "./default-branch";

// The first version that knows `onFailure`, which hooks/hooks.json sets to "block". Read in
// https://code.claude.com/docs/en/hooks on 2026-12-25.
export const minimumClaudeCode = "2.1.295";

const printed = /^(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?:\s|$)/;

// The claude on the PATH is the one a terminal starts. The desktop app brings its own, which no
// command here can ask, so the text names the one it speaks of.
export const claudeCodeFinding = ({ run, cwd }: { run: Run; cwd: string }): Finding => {
  const answer = answerOf({
    run,
    input: { command: "claude", args: ["--version"], cwd, timeout: 10_000 },
  });
  const version = printed.exec(answer)?.[1];

  if (version === undefined) {
    return {
      verdict: "?",
      text: `Claude Code: version unknown, claude --version does not say it here; ccgh needs ${minimumClaudeCode} or later`,
    };
  }

  if (Bun.semver.order(version, minimumClaudeCode) < 0) {
    return {
      verdict: "warn",
      text: `the claude on the PATH is ${version}, older than ${minimumClaudeCode}: when ccgh's hook fails there, the call goes ahead unjudged; run claude update, or update it the way it was installed`,
    };
  }

  return {
    verdict: "ok",
    text: `the claude on the PATH is ${version}, and ccgh needs ${minimumClaudeCode} or later`,
  };
};
