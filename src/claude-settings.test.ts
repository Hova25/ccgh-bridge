import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectSettings, projectSettingsFile } from "./claude-settings";

let repository = "";

const settings = (text: string) => writeFile(join(repository, projectSettingsFile), text, "utf8");

beforeEach(async () => {
  repository = await mkdtemp(join(tmpdir(), "ccgh-settings-"));
  await mkdir(join(repository, ".claude"));
});

afterEach(async () => {
  await rm(repository, { recursive: true, force: true });
});

describe("projectSettings", () => {
  it("names the other keys without their values, since one may hold a token", async () => {
    await settings(
      JSON.stringify({
        enabledPlugins: { "ccgh@ccgh-bridge": true, "off@market": false },
        extraKnownMarketplaces: { "ccgh-bridge": { source: { source: "github", repo: "o/r" } } },
        env: { A_TOKEN: "not-to-be-shown" },
      }),
    );

    const read = projectSettings({ repository });

    expect(read).toEqual({
      enablesCcgh: true,
      plugins: ["ccgh@ccgh-bridge"],
      marketplaces: ["ccgh-bridge"],
      otherKeys: ["env"],
    });
    expect(JSON.stringify(read)).not.toContain("not-to-be-shown");
  });

  it("says nothing of a file that is missing or is not JSON", async () => {
    expect(projectSettings({ repository })).toBeNull();

    await settings("{ nope");
    expect(projectSettings({ repository })).toBeNull();
  });

  it("finds no plugin in a file of another shape", async () => {
    for (const text of ["null", "[]", '{ "enabledPlugins": ["ccgh@x"] }']) {
      await settings(text);
      expect(projectSettings({ repository })?.enablesCcgh, text).toBe(false);
    }
  });
});
