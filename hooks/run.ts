#!/usr/bin/env bun
import { join } from "node:path";
import { messageOf } from "../src/errors";
import type { Verdict } from "./judge";

const plugin = join(import.meta.dir, "..");

// This failure stops every command and every write, so its reason carries the way out.
const failed = (error: unknown): Verdict => ({
  kind: "refuse",
  reason: [
    `hook failed: ${messageOf(error)}`,
    "ccgh refuses what it could not judge. When every call is refused this way, the plugin itself is broken.",
    `Repair it from a terminal with \`bun install\` in ${plugin},`,
    "or turn it off with `claude plugin disable ccgh@ccgh-bridge` and start Claude Code again.",
  ].join("\n"),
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
