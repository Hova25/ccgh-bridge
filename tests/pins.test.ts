import { describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";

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

// init.ts holds its steps inside string literals, so a reference ends at a quote as well as at
// a blank, and its comment ends before the closing quote. The boundary keeps words such as
// "refuses:" in a comment out.
const usePattern = /\buses:\s*([^\s"'`]+)([^"'`\n]*)/g;

const notPinned = ({ file, reference }: { file: string; reference: string }): boolean =>
  reference === "./" ||
  reference === "__ACTION__" ||
  (file === ".github/workflows/ccgh-action.yml" && reference === "Hova25/ccgh-bridge@main");

const uses = async (): Promise<Use[]> => {
  const found: Use[] = [];

  for (const file of await sources()) {
    const text = await readFile(join(root, file), "utf8");

    for (const [, reference = "", rest = ""] of text.matchAll(usePattern)) {
      if (notPinned({ file, reference })) continue;

      const [action = "", sha = ""] = reference.split("@");

      found.push({ file, action, pin: `${sha} ${rest.trim()}` });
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
      expect(pin, `${file}: ${action}`).toMatch(/^[0-9a-f]{40} # v\d+(\.\d+){0,2}$/);
    }
  });

  // Dependabot updates .github/workflows and action.yml only; this is what makes its pull
  // request fail until the templates and init.ts carry the same line.
  it("are pinned to the same commit and version everywhere", async () => {
    const pins = new Map<string, Set<string>>();

    for (const { action, pin } of await uses()) {
      pins.set(action, (pins.get(action) ?? new Set()).add(pin));
    }

    for (const [action, seen] of pins) expect([...seen], action).toHaveLength(1);
  });

  it("are kept up to date by Dependabot", async () => {
    const config = load(await readFile(join(root, ".github/dependabot.yml"), "utf8")) as {
      updates: { "package-ecosystem": string; directory: string }[];
    };

    expect(config.updates).toContainEqual(
      expect.objectContaining({ "package-ecosystem": "github-actions", directory: "/" }),
    );
  });
});
