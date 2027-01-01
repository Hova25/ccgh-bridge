import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "../../tests/processes";
import { run } from "./commits";

const dated = "2026-01-01-0900-probe";
const record = `docs/ccgh-bridge/app/fixes/${dated}.md`;
const good = `fix(app): judge a command\n\nIt was wrong.\n\nRecord: ${dated}`;
const on = '{ "commits": { "ci": true } }';

let root = "";
let clone = "";

const git = ({ cwd = clone, args }: { cwd?: string; args: string[] }): string => {
  const { exitCode, stdout, stderr } = spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
    { cwd },
  );

  expect(exitCode, stderr.toString()).toBe(0);

  return stdout.toString().trim();
};

const commit = async ({
  message,
  files = {},
  author = "t <t@example.invalid>",
}: {
  message: string;
  files?: Record<string, string>;
  author?: string;
}): Promise<string> => {
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(clone, file)), { recursive: true });
    await writeFile(join(clone, file), text, "utf8");
  }

  git({ args: ["add", "-A"] });
  git({ args: ["commit", "-q", "--allow-empty", `--author=${author}`, "-m", message] });

  return git({ args: ["rev-parse", "--short=7", "HEAD"] });
};

// What the command says and answers, on the branch of a pull request into `main`.
const judged = async ({
  argv = ["main"],
  from = ".",
  environment = {},
}: {
  argv?: string[];
  from?: string;
  environment?: Record<string, string>;
} = {}): Promise<{ code: number; said: string }> => {
  const spies = [process.stdout, process.stderr].map((stream) =>
    spyOn(stream, "write").mockImplementation(() => true),
  );

  try {
    const code = await run({ argv, cwd: join(clone, from), environment });

    return { code, said: spies.flatMap((spy) => spy.mock.calls.map(([text]) => text)).join("") };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-commits-"));
  clone = join(root, "clone");

  git({ cwd: root, args: ["init", "-q", "--bare", "-b", "main", "origin.git"] });
  git({ cwd: root, args: ["clone", "-q", "origin.git", "clone"] });
  git({ args: ["switch", "-q", "-C", "main"] });
  await commit({ message: "first", files: { "a.txt": "a\n" } });
  git({ args: ["push", "-q", "origin", "main"] });
  git({ args: ["switch", "-q", "-c", "work"] });
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe("ccgh commits", () => {
  it("accepts the commits that follow the format", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    await commit({
      message: "docs(app): decide\n\nIt had to be.",
      files: { "docs/ccgh-bridge/app/decisions/001-x.md": "x\n" },
    });

    expect(await judged()).toEqual({ code: 0, said: "commits: 2 judged, 0 left alone\n" });
  });

  it("judges the same from a directory below the root", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    await commit({ message: "Update things", files: { "src/a.ts": "x\n" } });

    expect((await judged({ from: "src" })).said).toBe((await judged()).said);
    expect((await judged({ from: "src" })).code).toBe(1);
  });

  it("names each commit it refuses, with its faults and the format", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });

    const one = await commit({ message: "Update things" });
    const other = await commit({ message: `fix(app): a\n\nwhy\n\nRecord: ${dated}-not` });
    const { code, said } = await judged();

    expect(code).toBe(1);
    expect(said).toContain(`${one} "Update things"\n- The title is not`);
    expect(said).toContain(`${other} "fix(app): a"\n- \`Record: ${dated}-not\` names no fix`);
    expect(said).toContain("Record: <fix>, <iteration> or <iteration>/<task>");
    expect(said.match(/^[0-9a-f]{7} "/gm)).toHaveLength(2);
    expect(said.indexOf(one)).toBeLessThan(said.indexOf(other));
  });

  // Nothing made before a project turns CI on is ever judged, nor what comes once it is off again.
  it("judges a commit by the settings it holds itself", async () => {
    await commit({ message: "before any setting" });
    await commit({ message: "before the key", files: { "ccgh.json": "{}" } });
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    await commit({
      message: "convention off",
      files: { "ccgh.json": '{ "commits": { "ci": true, "convention": false } }' },
    });
    await commit({ message: "ci off", files: { "ccgh.json": '{ "commits": { "ci": false } }' } });

    expect(await judged()).toEqual({ code: 0, said: "commits: 1 judged, 4 left alone\n" });
  });

  it('judges with the convention set to "always" as it does by default', async () => {
    await commit({
      message: good,
      files: {
        "ccgh.json": '{ "commits": { "ci": true, "convention": "always" } }',
        [record]: "x\n",
      },
    });
    expect((await judged()).code).toBe(0);

    await commit({ message: "Update things" });
    expect((await judged()).code).toBe(1);
  });

  it("looks for records in the tree of the commit, under the content directory it names", async () => {
    await commit({
      message: good,
      files: {
        "ccgh.json": '{ "content": "./notes/", "commits": { "ci": true } }',
        [`notes/app/fixes/${dated}.md`]: "x\n",
      },
    });
    await rm(join(clone, "notes"), { recursive: true });
    await commit({
      message: "chore(app): remove the notes\n\nwhy\n\nRecord: x",
      files: { "ccgh.json": "{}" },
    });

    expect((await judged()).code).toBe(0);
  });

  it("leaves merges and the commits of GitHub's bots alone", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    await commit({ message: "[bot] Mirror 1 fix record(s)" });
    await commit({
      message: "Bump a from 1 to 2",
      author: "dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>",
    });
    git({ args: ["switch", "-q", "-c", "side", "HEAD~1"] });
    await commit({ message: good });
    git({ args: ["switch", "-q", "work"] });
    git({ args: ["merge", "-q", "--no-ff", "-m", "Merge side", "side"] });

    expect(await judged()).toEqual({ code: 0, said: "commits: 2 judged, 2 left alone\n" });
  });

  it("leaves out the first commit of a history merged into this one", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    git({ args: ["switch", "-q", "--orphan", "other"] });
    await commit({ message: "first of another", files: { "ccgh.json": on } });
    git({ args: ["switch", "-q", "work"] });
    git({
      args: ["merge", "-q", "--allow-unrelated-histories", "-m", "Merge other", "other"],
    });

    expect(await judged()).toEqual({ code: 0, said: "commits: 1 judged, 0 left alone\n" });
  });

  it("says which commit it could not judge, whose ccgh.json cannot be read", async () => {
    const id = await commit({ message: "broken", files: { "ccgh.json": "{ not json" } });
    const { code, said } = await judged();

    expect(code).toBe(0);
    expect(said).toContain(`not judged: ${id} "broken": `);
  });

  it("takes the base from the pull request event, and refuses to guess one", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });

    expect((await judged({ argv: [], environment: { GITHUB_BASE_REF: "main" } })).code).toBe(0);
    expect(await judged({ argv: [] })).toEqual({
      code: 2,
      said: expect.stringContaining("commits needs the branch the pull request targets"),
    });
  });

  it("says in one line that it cannot read the commits", async () => {
    const { code, said } = await judged({ argv: ["no-such-branch"] });

    expect(code).toBe(2);
    expect(said).toContain("cannot read the commits made since no-such-branch on origin: ");
    expect(said).not.toContain("    at ");
  });
});
