#!/usr/bin/env bun
import { messageOf } from "../src/errors";
import type { Verdict } from "./judge";

const failed = (error: unknown): Verdict => ({
  kind: "refuse",
  reason: `hook failed: ${messageOf(error)}`,
});

const judged = async (): Promise<Verdict> => {
  try {
    // Imported here and not above, so that a package that is missing is told like any other failure.
    const { answer } = await import("./answer");

    return answer(await Bun.stdin.text());
  } catch (error) {
    return failed(error);
  }
};

const verdict = await judged();

if (verdict.kind === "refuse") {
  process.stderr.write(`${verdict.reason}\n`);
  process.exit(2);
}

if (verdict.kind === "ask") {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: verdict.reason,
      },
    }),
  );
}

process.exit(0);
