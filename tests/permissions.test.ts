import { describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";

const root = fileURLToPath(new URL("..", import.meta.url));

type Permissions = Record<string, "read" | "write">;
type Workflow = { permissions?: unknown; jobs: Record<string, { permissions?: unknown }> };

const bridge: Permissions = { contents: "write", issues: "write", "pull-requests": "write" };

// The bridge's jobs may each open the bot/ship pull request, through commitToIterationBranch,
// so none of them can drop a scope without changing the bridge itself.
const expected: Record<string, Record<string, Permissions>> = {
  "ccgh-validate.yml": { validate: { contents: "read" } },
  "ccgh-push.yml": { push: bridge },
  "ccgh-fixes.yml": { fixes: bridge },
  "ccgh-sync.yml": { sync: bridge },
  "ccgh-reconcile.yml": { reconcile: bridge },
  "ccgh-pages.yml": {
    build: { contents: "read" },
    deploy: { pages: "write", "id-token": "write" },
  },
  "ccgh-action.yml": { "by-reference": { contents: "read" } },
  "verify.yml": { verify: { contents: "read" } },
  "verify-intel.yml": { "verify-intel": { contents: "read" } },
  "release.yml": { release: { contents: "write" } },
  "pins-for-dependabot.yml": { pins: {} },
};

const directories = ["src/workflows", "src/workflows/optional", ".github/workflows"];

const workflows = async (): Promise<{ file: string; name: string }[]> =>
  (
    await Promise.all(
      directories.map(async (directory) =>
        (
          await readdir(join(root, directory))
        )
          .filter((name) => name.endsWith(".yml"))
          .map((name) => ({ file: `${directory}/${name}`, name })),
      ),
    )
  ).flat();

describe("every workflow", () => {
  it("has an entry in the table, so that a new one is decided rather than inherited", async () => {
    for (const { file, name } of await workflows()) {
      expect(Object.keys(expected), file).toContain(name);
    }
  });

  it("denies everything at the top and grants each job only what it needs", async () => {
    for (const { file, name } of await workflows()) {
      const workflow = load(await readFile(join(root, file), "utf8")) as Workflow;
      const jobs = expected[name] ?? {};

      expect(workflow.permissions, file).toEqual({});
      expect(Object.keys(workflow.jobs).sort(), file).toEqual(Object.keys(jobs).sort());

      for (const [job, permissions] of Object.entries(jobs)) {
        expect(workflow.jobs[job]?.permissions, `${file}: ${job}`).toEqual(permissions);
      }
    }
  });
});
