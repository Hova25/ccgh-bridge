import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { callsSetupAction, setupStep } from "./setup-action";

const workflow = (steps: string[]) =>
  `${["jobs:", "  validate:", "    steps:", "      - run: bun install", ...steps].join("\n")}\n`;

const prettier = join(import.meta.dir, "..", "node_modules", "prettier", "bin", "prettier.cjs");

const formatted = ({ text, options }: { text: string; options: string[] }) =>
  execFileSync(process.execPath, [prettier, "--parser=yaml", ...options], {
    input: text,
    encoding: "utf8",
  });

describe("callsSetupAction", () => {
  it("recognises the step ccgh init writes", () => {
    expect(callsSetupAction({ workflow: workflow(setupStep) })).toBe(true);
  });

  it("recognises it once Prettier has moved it", () => {
    const written = workflow(setupStep);
    const text = formatted({ text: written, options: ["--tab-width=4"] });

    expect(text).not.toContain(setupStep.join("\n"));
    expect(callsSetupAction({ workflow: text })).toBe(true);
  });

  it.each([
    ["has no such step", workflow([])],
    ["calls the action on a condition of its own", workflow([...setupStep, "        if: false"])],
    ["only names it in a comment", workflow(setupStep.map((line) => `#${line}`))],
    ["is empty", ""],
    ["cannot be read", "jobs: [\n"],
  ])("does not when the workflow %s", (_, text) => {
    expect(callsSetupAction({ workflow: text })).toBe(false);
  });
});
