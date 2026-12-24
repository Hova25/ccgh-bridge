import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";

const root = fileURLToPath(new URL("..", import.meta.url));

type Workflow = {
  on: Record<string, unknown>;
  jobs: Record<string, { "runs-on": string; steps: unknown[] } | undefined>;
};

const workflow = async (name: string): Promise<Workflow> =>
  load(await readFile(join(root, ".github/workflows", name), "utf8")) as Workflow;

describe("the check on Intel Macs", () => {
  it("runs on one, where `macos-latest` is an Apple one", async () => {
    const { jobs } = await workflow("verify-intel.yml");

    expect(jobs["verify-intel"]?.["runs-on"]).toMatch(/^macos-\d+-intel$/);
  });

  it("runs each week, on demand, and on the pull request that prepares a release", async () => {
    const { on } = await workflow("verify-intel.yml");
    const release = await workflow("release.yml");

    expect(on.schedule).toEqual([{ cron: expect.stringMatching(/^\d+ \d+ \* \* [0-6]$/) }]);
    expect(on).toHaveProperty("workflow_dispatch");
    expect(on.pull_request).toEqual({ paths: (release.on.push as { paths: string[] }).paths });
  });

  it("runs what the other systems run", async () => {
    const intel = await workflow("verify-intel.yml");
    const others = await workflow("verify.yml");
    const steps = others.jobs.verify?.steps;

    expect(steps?.length).toBeGreaterThan(0);
    expect(intel.jobs["verify-intel"]?.steps).toEqual(steps as unknown[]);
  });
});
