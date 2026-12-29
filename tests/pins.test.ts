import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";
import { copyPins, pinned, report, usesIn } from "../scripts/pins";

const root = fileURLToPath(new URL("..", import.meta.url));

type Use = { file: string; action: string; pin: string };

const yamlIn = async (directory: string): Promise<string[]> =>
  (await readdir(join(root, directory)))
    .filter((name) => name.endsWith(".yml"))
    .map((name) => `${directory}/${name}`);

const sources = async (): Promise<string[]> => [
  ...(await yamlIn("src/workflows")),
  ...(await yamlIn("src/workflows/optional")),
  ...(await yamlIn(".github/workflows")),
  "action.yml",
  "src/commands/init.ts",
];

const notPinned = ({ file, reference }: { file: string; reference: string }): boolean =>
  reference === "./" ||
  reference === "__ACTION__" ||
  (file === ".github/workflows/ccgh-action.yml" && reference === "Hova25/ccgh-bridge@main");

const uses = async (): Promise<Use[]> => {
  const found: Use[] = [];

  for (const file of await sources()) {
    const text = await readFile(join(root, file), "utf8");

    for (const { reference, action, pin } of usesIn(text)) {
      if (!notPinned({ file, reference })) found.push({ file, action, pin });
    }
  }

  return found;
};

describe("third-party actions", () => {
  it("are found, so that the test reads what it means to", async () => {
    const actions = new Set((await uses()).map((use) => use.action));

    expect([...actions].sort()).toEqual([
      "actions/checkout",
      "actions/configure-pages",
      "actions/deploy-pages",
      "actions/setup-node",
      "actions/upload-pages-artifact",
      "oven-sh/setup-bun",
      "pnpm/action-setup",
    ]);
  });

  it("are pinned to a full commit, with their version beside it", async () => {
    for (const { file, action, pin } of await uses()) {
      expect(pin, `${file}: ${action}`).toMatch(pinned);
    }
  });

  // Dependabot updates .github/workflows and action.yml only; this is what makes its pull
  // request fail until `bun run pins` has copied the line to the templates and init.ts.
  it("are pinned to the same commit and version everywhere", async () => {
    const pins = new Map<string, Set<string>>();

    for (const { action, pin } of await uses()) {
      pins.set(action, (pins.get(action) ?? new Set()).add(pin));
    }

    for (const [action, seen] of pins) expect([...seen], action).toHaveLength(1);
  });

  // One that only src/ names is never proposed by Dependabot, and grows old without a word.
  it("are all in .github/workflows, where Dependabot reads them", async () => {
    const all = await uses();
    const read = new Set(
      all.filter(({ file }) => file.startsWith(".github/")).map(({ action }) => action),
    );

    for (const { file, action } of all) expect([...read], `${file}: ${action}`).toContain(action);
  });

  it("that no workflow of this repository uses sit in one that never runs", async () => {
    const file = join(root, ".github/workflows/pins-for-dependabot.yml");
    const workflow = load(await readFile(file, "utf8")) as {
      on: unknown;
      jobs: Record<string, { if: unknown }>;
    };

    expect(workflow.on).toBe("workflow_dispatch");
    expect(Object.values(workflow.jobs).map((job) => job.if)).toEqual([false]);
  });
});

describe("Dependabot", () => {
  const updates = async () =>
    (
      load(await readFile(join(root, ".github/dependabot.yml"), "utf8")) as {
        updates: Record<string, unknown>[];
      }
    ).updates;

  it("looks each week for versions of the actions at least seven days old", async () => {
    expect(await updates()).toContainEqual({
      "package-ecosystem": "github-actions",
      directory: "/",
      schedule: { interval: "weekly" },
      cooldown: { "default-days": 7 },
      groups: { actions: { patterns: ["*"] } },
    });
  });

  it("does the same for the packages, each major version on its own", async () => {
    expect(await updates()).toContainEqual({
      "package-ecosystem": "bun",
      directory: "/",
      schedule: { interval: "weekly" },
      cooldown: { "default-days": 7 },
      groups: { packages: { "update-types": ["minor", "patch"] } },
    });
  });
});

describe("bun run pins", () => {
  const old = `${"a".repeat(40)} # v1.2.0`;
  const minor = `${"b".repeat(40)} # v1.3.0`;
  const major = `${"c".repeat(40)} # v2.0.0`;
  let copy = "";

  const write = (file: string, text: string) => writeFile(join(copy, file), text, "utf8");
  const read = (file: string) => readFile(join(copy, file), "utf8");
  const targets = ["src/workflows/a.yml", "src/workflows/optional/b.yml", "src/commands/init.ts"];
  const everyTarget = () => Promise.all(targets.map(read));

  beforeEach(async () => {
    copy = await mkdtemp(join(tmpdir(), "ccgh pins "));

    for (const directory of [".github/workflows", "src/workflows/optional", "src/commands"]) {
      await mkdir(join(copy, directory), { recursive: true });
    }

    await write(
      ".github/workflows/a.yml",
      `      - uses: x/one@${minor}\n      - uses: Hova25/ccgh-bridge@main\n`,
    );
    await write(".github/workflows/idle.yml", `      - uses: x/two@${major}\n`);
    await write("action.yml", `    - uses: x/one@${old}\n`);
    await write(
      "src/workflows/a.yml",
      `# refuses: nothing\n      - uses: x/one@${old}\n        with:\n          a: 1\n      - uses: __ACTION__\n`,
    );
    await write("src/workflows/optional/b.yml", `        uses: x/one@${old}\n      - uses: ./\n`);
    await write(
      "src/commands/init.ts",
      `const steps = [["      - uses: x/two@${old}", "        with:"], ["      - uses: x/one@${old}"]];\n`,
    );
  });

  afterEach(async () => {
    await rm(copy, { recursive: true, force: true });
  });

  it("copies each commit and its version to the templates and to init.ts, and nothing else", async () => {
    await copyPins({ root: copy });

    expect(await everyTarget()).toEqual([
      `# refuses: nothing\n      - uses: x/one@${minor}\n        with:\n          a: 1\n      - uses: __ACTION__\n`,
      `        uses: x/one@${minor}\n      - uses: ./\n`,
      `const steps = [["      - uses: x/two@${major}", "        with:"], ["      - uses: x/one@${minor}"]];\n`,
    ]);
    // Dependabot writes this one itself.
    expect(await read("action.yml")).toBe(`    - uses: x/one@${old}\n`);
  });

  it("says what it changed, and which version is a major one", async () => {
    const lines = report(await copyPins({ root: copy })).split("\n");

    expect(lines[0]).toBe("x/one: v1.2.0 (aaaaaaa) -> v1.3.0 (bbbbbbb), 3 files");
    expect(lines[1]).toBe("x/two: v1.2.0 (aaaaaaa) -> v2.0.0 (ccccccc), 1 file, MAJOR VERSION");
  });

  it("changes nothing the second time", async () => {
    await copyPins({ root: copy });
    const first = await everyTarget();
    const second = await copyPins({ root: copy });

    expect(second).toEqual({ problems: [], changes: [] });
    expect(await everyTarget()).toEqual(first);
  });

  // A version that keeps its name on another commit is what a stolen tag looks like.
  it("says so when a version is the same on another commit", async () => {
    await write(".github/workflows/a.yml", `      - uses: x/one@${"d".repeat(40)} # v1.2.0\n`);

    expect(report(await copyPins({ root: copy }))).toContain("SAME VERSION, ANOTHER COMMIT");
  });

  it.each([
    ["one action has two pins", "      - uses: x/one@PIN\n", "x/one"],
    ["a pin is a tag", "      - uses: x/three@v1\n", "x/three"],
    ["a commit has no version beside it", `      - uses: x/three@${"e".repeat(40)}\n`, "x/three"],
  ])("refuses and writes nothing when %s", async (_, line, action) => {
    const before = await everyTarget();
    await write(".github/workflows/z.yml", line.replace("PIN", old));

    const outcome = await copyPins({ root: copy });

    expect(outcome.problems.join("\n")).toContain(action);
    expect(outcome.changes).toEqual([]);
    expect(await everyTarget()).toEqual(before);
  });

  it("refuses and writes nothing when a template uses an action no workflow has", async () => {
    await rm(join(copy, ".github/workflows/idle.yml"));
    const before = await everyTarget();
    const outcome = await copyPins({ root: copy });

    expect(outcome.problems).toEqual([
      "x/two, in src/commands/init.ts, is in no file of .github/workflows",
    ]);
    expect(await everyTarget()).toEqual(before);
  });
});
