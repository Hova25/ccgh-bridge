import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existingIteration, iterationDirectory } from "./iteration-reference";

const shape = "expected <domain>/<yyyy-mm-dd-HHMM>-<slug>";

describe("iterationDirectory", () => {
  it("places an iteration under its domain", () => {
    expect(iterationDirectory("engine/2026-09-14-1703-probe")).toBe(
      "engine/iterations/2026-09-14-1703-probe",
    );
  });

  it.each([
    "../..",
    "a/../..",
    "../2026-09-14-1703-probe",
    "engine",
    "engine/",
    "engine/probe",
    "engine/2026-09-14-1703-probe/extra",
    "engine/2026-09-14-1703-probe/..",
    "engine\\2026-09-14-1703-probe",
    "/engine/2026-09-14-1703-probe",
    "C:/engine/2026-09-14-1703-probe",
    "Engine/2026-09-14-1703-probe",
    "engine/2026-09-14-1703-probe\n",
    "",
  ])("refuses %j", (reference) => {
    expect(() => iterationDirectory(reference)).toThrow(shape);
  });

  it("shows a character that would hide in the message", () => {
    expect(() => iterationDirectory("engine/\u202eprobe")).toThrow("engine/\\u{202e}probe");
  });
});

describe("existingIteration", () => {
  let root = "";

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "ccgh-reference-"));

    await mkdir(join(root, "engine", "iterations", "2026-09-14-1703-probe"), { recursive: true });
    await mkdir(join(root, "engine", "iterations", "2026-09-14-1703-bare"), { recursive: true });
    await writeFile(join(root, "engine", "iterations", "2026-09-14-1703-probe", "spec.md"), "");
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("gives the directory of an iteration that exists", () => {
    expect(existingIteration({ root, reference: "engine/2026-09-14-1703-probe" })).toBe(
      "engine/iterations/2026-09-14-1703-probe",
    );
  });

  it("says which of the domain and the iteration is missing", () => {
    expect(() => existingIteration({ root, reference: "ghost/2026-09-14-1703-probe" })).toThrow(
      "domain ghost does not exist",
    );
    expect(() => existingIteration({ root, reference: "engine/2026-09-14-1703-ghost" })).toThrow(
      "engine/2026-09-14-1703-ghost does not exist",
    );
  });

  it("refuses a directory that holds no specification", () => {
    expect(() => existingIteration({ root, reference: "engine/2026-09-14-1703-bare" })).toThrow(
      "engine/iterations/2026-09-14-1703-bare/spec.md is missing",
    );
  });

  it("checks the shape before it looks at the disk", () => {
    expect(() => existingIteration({ root, reference: "engine/../.." })).toThrow(shape);
  });
});
