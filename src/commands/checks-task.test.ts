import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkProposal } from "./checks-task";

let repository = "";

beforeEach(async () => {
  repository = await mkdtemp(join(tmpdir(), "ccgh-checks-"));
});

afterEach(async () => {
  await rm(repository, { recursive: true, force: true });
});

describe("checkProposal", () => {
  it("names the file it cannot read", async () => {
    await writeFile(join(repository, "package.json"), "{ nope", "utf8");

    expect(() => checkProposal({ repository })).toThrow("package.json is not valid JSON");
  });
});
