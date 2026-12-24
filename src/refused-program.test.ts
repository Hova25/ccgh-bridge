import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { refusalIn, refusalOf } from "./refused-program";

const program = "C:\\my projects\\repo\\node_modules\\@biomejs\\cli-win32-x64\\biome.exe";
const quoted = program.replaceAll("\\", "\\\\");

const reports = {
  "an error Bun prints": `42 | 		: PLATFORMS?.[platform]?.[arch]
EUNKNOWN: unknown error, uv_spawn
   syscall: "spawnSync ${quoted}",
     errno: -4094,
 spawnargs: [
  "format", "--stdin-file-path=a.json"
],
      code: "EUNKNOWN"
`,
  "an error Node prints": `Error: spawnSync ${program} UNKNOWN
    at Object.spawnSync (node:internal/child_process:1120:20) {
  errno: -4094,
  code: 'UNKNOWN',
  syscall: 'spawnSync ${quoted}',
  path: '${quoted}',
}
`,
};

describe("a program Windows refuses to start", () => {
  for (const [name, report] of Object.entries(reports)) {
    it(`is named from ${name}`, () => {
      expect(refusalIn({ report, platform: "win32" })).toStartWith(
        `Windows did not start ${program}.`,
      );
    });
  }

  it("is named by its command when `bun run` names nothing", () => {
    const report =
      '$ bun run lint\n$ biome check --write\r\nbun: unknown error: \nerror: script "lint" exited with code 1\n';

    expect(refusalIn({ report, platform: "win32" })).toStartWith(
      "Windows did not start a program of `biome check --write`.",
    );
  });

  it("is named when the command itself is refused", () => {
    expect(refusalOf({ code: "EUNKNOWN", program: "biome", platform: "win32" })).toStartWith(
      "Windows did not start biome.",
    );
    expect(refusalOf({ code: "ENOENT", program: "biome", platform: "win32" })).toBeNull();
    expect(refusalOf({ code: undefined, program: "biome", platform: "win32" })).toBeNull();
  });

  it("comes with where Windows lists it and what to do", () => {
    const said = refusalOf({ code: "EUNKNOWN", program: "biome", platform: "win32" });

    expect(said).toContain("leave it on");
    expect(said).toContain("CodeIntegrity > Operational");
    expect(said).toContain("node_modules/.bin");
  });

  it("is not seen in any other failure", () => {
    for (const report of [
      "",
      "a.ts:1:1 lint/suspicious/noDebugger",
      'syscall: "spawnSync git",\n errno: -4058,\n code: "ENOENT"',
      'error: script "lint" exited with code 1',
      'syscall: "open",\n code: "EUNKNOWN"',
    ]) {
      expect(refusalIn({ report, platform: "win32" }), report).toBeNull();
    }
  });

  it("is never announced on another system", () => {
    for (const report of Object.values(reports)) {
      expect(refusalIn({ report, platform: "linux" })).toBeNull();
      expect(refusalIn({ report, platform: "darwin" })).toBeNull();
    }

    expect(refusalOf({ code: "EUNKNOWN", program: "biome", platform: "linux" })).toBeNull();
  });

  // Windows answers for a file that is no program exactly what it answers for one a policy refuses.
  it.skipIf(process.platform !== "win32")("answers what these tests say it does", () => {
    const refused = join(mkdtempSync(join(tmpdir(), "ccgh refused ")), "tool.exe");
    const start = `require("node:child_process").execFileSync(${JSON.stringify(refused)})`;

    writeFileSync(refused, "not a program");

    const { stderr } = spawnSync(process.execPath, ["-e", start], { encoding: "utf8" });

    expect(refusalIn({ report: stderr })).toStartWith(`Windows did not start ${refused}.`);
  });
});
