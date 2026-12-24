import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";

const root = fileURLToPath(new URL("..", import.meta.url));

type Step = { uses?: string; run?: string; with?: Record<string, string> };
type Job = { needs?: string; outputs?: Record<string, string>; steps: Step[] };

const jobs = async (file: string): Promise<Record<string, Job | undefined>> =>
  (load(await readFile(join(root, file), "utf8")) as { jobs: Record<string, Job> }).jobs;

const step = ({ job, action }: { job: Job | undefined; action: string }): Step | undefined =>
  job?.steps.find(({ uses }) => uses?.startsWith(`actions/${action}@`));

describe.each(["src/workflows/optional/ccgh-pages.yml", ".github/workflows/ccgh-pages.yml"])(
  "%s",
  (file) => {
    it("runs nothing of the repository in the job that may publish", async () => {
      const { deploy } = await jobs(file);

      expect(deploy?.needs).toBe("build");
      expect(deploy?.steps.map(({ uses }) => uses?.split("@")[0])).toEqual([
        "actions/configure-pages",
        "actions/deploy-pages",
      ]);
    });

    // GitHub refuses to publish when a run holds two artifacts of one name, and a run keeps those
    // of its earlier attempts.
    it("uploads the site under a name of its own at each attempt", async () => {
      const { build } = await jobs(file);
      const upload = step({ job: build, action: "upload-pages-artifact" });

      expect(upload?.with?.name).toContain("github.run_attempt");
    });

    // When only the publication is run again its attempt is a new one, and the site is still under
    // the name the build gave it.
    it("publishes the artifact the build names, not the one of its own attempt", async () => {
      const { build, deploy } = await jobs(file);
      const upload = step({ job: build, action: "upload-pages-artifact" });
      const publish = step({ job: deploy, action: "deploy-pages" });

      expect(build?.outputs?.artifact).toBe(upload?.with?.name as string);
      expect(publish?.with?.artifact_name).toMatch(/^\$\{\{ needs\.build\.outputs\.artifact \}\}$/);
    });
  },
);
