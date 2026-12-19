import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pipe } from "../src/format";
import { hostRepository } from "../tests/host";
import { afterWrite } from "./format";

const task = "docs/ccgh-bridge/plugin/iterations/2026-01-01-0900-probe/tasks/01-a.md";
const wide = [
  "---",
  "title: A",
  "order: 1",
  "---",
  "",
  "# A",
  "",
  "A paragraph far longer than forty columns, which Prettier rewraps when it is asked to.",
  "",
].join("\n");
const narrow = JSON.stringify({ proseWrap: "always", printWidth: 40 });

const written = (root: string, file = task) => ({
  tool_input: { file_path: join(root, file) },
  tool_response: { filePath: join(root, file), type: "create" },
});

const prettierHost = (files: Record<string, string> = {}) =>
  hostRepository({
    files: { ".prettierrc": narrow, [task]: wide, ...files },
    install: ["prettier"],
  });

describe("the hook that formats what the model writes", () => {
  it("formats a file of the content directory and tells the model to read it again", async () => {
    const root = await prettierHost();

    expect(afterWrite({ input: written(root) })).toEqual({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext: `ccgh formatted ${task} with prettier to match this repository's settings; read it again before editing it.`,
      },
    });
    expect(await readFile(join(root, task), "utf8")).not.toBe(wide);
  });

  it("says nothing when the file is already formatted", async () => {
    const root = await prettierHost();

    afterWrite({ input: written(root) });

    expect(afterWrite({ input: written(root) })).toBeNull();
  });

  it("takes the path Windows gives, with backslashes", async () => {
    const root = await prettierHost();
    const path = join(root, task).replaceAll("/", "\\");

    expect(
      afterWrite({ input: { tool_input: { file_path: path }, tool_response: {} } }),
    ).not.toBeNull();
  });

  it("leaves a file outside the content directory alone", async () => {
    const root = await prettierHost({ "README.md": wide });

    expect(afterWrite({ input: written(root, "README.md") })).toBeNull();
    expect(await readFile(join(root, "README.md"), "utf8")).toBe(wide);
  });

  it("does nothing when the write failed", async () => {
    const root = await prettierHost();
    const input = { tool_input: { file_path: join(root, task) }, tool_response: "File not found" };

    expect(afterWrite({ input })).toBeNull();
    expect(await readFile(join(root, task), "utf8")).toBe(wide);
  });

  it("does nothing when no formatter is configured", async () => {
    const root = await hostRepository({ files: { [task]: wide } });

    expect(afterWrite({ input: written(root) })).toBeNull();
  });

  it("does nothing when ccgh.json turns formatting off", async () => {
    const root = await prettierHost({ "ccgh.json": '{ "format": false }' });

    expect(afterWrite({ input: written(root) })).toBeNull();
    expect(await readFile(join(root, task), "utf8")).toBe(wide);
  });

  it("tells the model when the formatter is configured but not installed", async () => {
    const root = await hostRepository({ files: { ".prettierrc": narrow, [task]: wide } });

    expect(afterWrite({ input: written(root) })).toEqual({
      decision: "block",
      reason: `ccgh could not format ${task}: prettier configured but not installed; install the repository's dependencies. It was written as is, and this repository's format check may refuse it.`,
    });
  });

  it("tells the model when ccgh.json's format key is not a boolean", async () => {
    const root = await prettierHost({ "ccgh.json": '{ "format": "yes" }' });

    expect(afterWrite({ input: written(root) })).toMatchObject({
      decision: "block",
      reason: expect.stringContaining("ccgh.json: format must be true or false"),
    });
  });

  it("tells the model when the formatter refuses the file, and leaves the file as written", async () => {
    const root = await prettierHost();
    const refusing: Pipe = () => ({ status: 2, stdout: "", stderr: "SyntaxError: nope" });

    expect(afterWrite({ input: written(root), pipe: refusing })).toEqual({
      decision: "block",
      reason: `ccgh could not format ${task}: prettier: SyntaxError: nope. It was written as is, and this repository's format check may refuse it.`,
    });
    expect(await readFile(join(root, task), "utf8")).toBe(wide);
  });

  it("says so when ccgh.json cannot be read, rather than skip the file in silence", async () => {
    const root = await prettierHost({ "ccgh.json": "{bad" });

    expect(afterWrite({ input: written(root) })).toMatchObject({
      decision: "block",
      reason: expect.stringContaining("ccgh.json is not valid JSON"),
    });
    expect(await readFile(join(root, task), "utf8")).toBe(wide);
  });

  it("follows the content directory ccgh.json names", async () => {
    const root = await prettierHost({ "ccgh.json": '{ "content": "notes" }', "notes/a.md": wide });

    expect(afterWrite({ input: written(root, "notes/a.md") })).not.toBeNull();
    expect(afterWrite({ input: written(root) })).toBeNull();
  });

  it("leaves alone a directory whose name only starts like the content directory", async () => {
    const sibling = "docs/ccgh-bridge-other/a.md";
    const root = await prettierHost({ [sibling]: wide });

    expect(afterWrite({ input: written(root, sibling) })).toBeNull();
    expect(await readFile(join(root, sibling), "utf8")).toBe(wide);
  });

  it("formats a file of the content directory whose name starts with two dots", async () => {
    const dotted = "docs/ccgh-bridge/..notes.md";
    const root = await prettierHost({ [dotted]: wide });

    expect(afterWrite({ input: written(root, dotted) })).not.toBeNull();
  });

  it("never writes through a link that leads out of the content directory", async () => {
    const root = await prettierHost();
    const outside = await mkdtemp(join(tmpdir(), "ccgh-outside-"));

    await writeFile(join(outside, "o.md"), wide, "utf8");
    await mkdir(join(root, "docs/ccgh-bridge"), { recursive: true });
    await symlink(outside, join(root, "docs/ccgh-bridge/linked"), "junction");

    expect(afterWrite({ input: written(root, "docs/ccgh-bridge/linked/o.md") })).toBeNull();
    expect(await readFile(join(outside, "o.md"), "utf8")).toBe(wide);
  });

  it("answers in JSON on stdout and exits 0, as Claude Code expects", async () => {
    const root = await hostRepository({ files: { ".prettierrc": narrow, [task]: wide } });
    const script = fileURLToPath(new URL("./format.ts", import.meta.url));
    const result = spawnSync(process.execPath, [script], {
      input: JSON.stringify(written(root)),
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).decision).toBe("block");
  });
});
