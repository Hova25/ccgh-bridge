import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./validate";

const content = join("docs", "ccgh-bridge");

let root = "";

const write = async ({ file, body }: { file: string; body: string }): Promise<void> => {
  await mkdir(join(root, content, file, ".."), { recursive: true });
  await writeFile(join(root, content, file), body, "utf8");
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-validate-"));
  await mkdir(join(root, ".git"));
  await mkdir(join(root, content), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("ccgh validate", () => {
  it("accepts a well-formed tree", async () => {
    await write({
      file: "engine/index.md",
      body: "---\ntitle: Engine\nsummary: The engine.\n---\n\nProse.\n",
    });

    expect(await run({ argv: [], cwd: root })).toBe(0);
  });

  it("refuses a domain missing its summary", async () => {
    await write({ file: "engine/index.md", body: "---\ntitle: Engine\n---\n\nProse.\n" });

    expect(await run({ argv: [], cwd: root })).toBe(1);
  });

  it("reads the root ccgh.json names rather than the convention", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "content": "elsewhere" }', "utf8");
    await mkdir(join(root, "elsewhere", "engine"), { recursive: true });
    await writeFile(
      join(root, "elsewhere", "engine", "index.md"),
      "---\ntitle: Engine\n---\n\nProse.\n",
      "utf8",
    );

    expect(await run({ argv: [], cwd: root })).toBe(1);
  });

  it("names a refused word that is no expression, before the hook has to use it", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "language": { "refuse": ["c++"] } }', "utf8");

    await expect(run({ argv: [], cwd: root })).rejects.toThrow(
      'ccgh.json: language.refuse[0] "c++"',
    );
  });

  it("says so when a configured content directory does not exist", async () => {
    await rm(join(root, content), { recursive: true });
    await writeFile(join(root, "ccgh.json"), '{ "content": "docs/ccgh-bridge" }', "utf8");

    expect(await run({ argv: [], cwd: root })).toBe(1);
  });

  it("accepts a repository that has not started yet", async () => {
    await rm(join(root, content), { recursive: true });

    // A repository that has just run `ccgh init` has no content, and a red build on its first
    // push is a bad first thing to happen. Nothing to validate is not the same as invalid.
    expect(await run({ argv: [], cwd: root })).toBe(0);
  });

  it("still refuses a content directory that was configured and is not there", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "content": "elsewhere" }', "utf8");

    // A repository that named its content directory and got it wrong is a typo, not a start.
    expect(await run({ argv: [], cwd: root })).toBe(1);
  });

  const printed = async ({
    settings,
    environment = {},
  }: {
    settings: string;
    environment?: Record<string, string>;
  }) => {
    const lines: string[] = [];
    const written = spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    await writeFile(join(root, "ccgh.json"), settings, "utf8");

    try {
      return { code: await run({ argv: [], cwd: root, environment }), text: lines.join("") };
    } finally {
      written.mockRestore();
    }
  };

  it("warns, without failing, while nobody has chosen the checks", async () => {
    const { code, text } = await printed({ settings: '{ "base": "main" }' });

    expect(code).toBe(0);
    expect(text).toContain("content is valid\n");
    expect(text).toContain("warn  check is missing from ccgh.json");
  });

  it("annotates the run on GitHub, where nobody opens the log of a green one", async () => {
    const { text } = await printed({ settings: "{}", environment: { GITHUB_ACTIONS: "true" } });

    expect(text).toContain("\n::warning title=ccgh::check is missing from ccgh.json");
  });

  it("says nothing of checks that are chosen, none included", async () => {
    for (const settings of ['{ "check": [] }', '{ "check": ["bun run lint"] }']) {
      expect((await printed({ settings })).text).toBe("content is valid\n");
    }
  });
});
