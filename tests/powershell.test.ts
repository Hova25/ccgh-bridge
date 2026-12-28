import { beforeEach, describe, expect, it } from "bun:test";
import { copyFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { spawnSync } from "./processes";

const bin = join(import.meta.dir, "..", "bin");
const windows = process.env.SystemRoot ?? "";
const powershell = join(windows, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

// PowerShell hands a file without an extension to Windows, which opens a window and answers 0.
// The test stops before that, so that no window opens on the machine of whoever runs it.
const refuseTheWindow = "if ((Get-Command ccgh).Name -eq 'ccgh') { exit 99 }";

const run = ({ command, path }: { command: string; path: string[] }) => {
  const inherited = Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH");
  const { exitCode, stdout, stderr } = spawnSync(
    [
      powershell,
      ...["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command"],
      `${refuseTheWindow}; ${command}; exit $LASTEXITCODE`,
    ],
    { env: { ...Object.fromEntries(inherited), PATH: path.join(delimiter) } },
  );

  return { exitCode, stdout: stdout.toString().trim(), stderr: stderr.toString() };
};

describe.skipIf(process.platform !== "win32")("ccgh, typed in PowerShell", () => {
  const path = process.env.PATH ?? "";
  let plugin: string;

  beforeEach(async () => {
    plugin = join(await mkdtemp(join(tmpdir(), "ccgh-powershell-")), "a plugin", "bin");
    await mkdir(plugin, { recursive: true });
  });

  it("runs the command", () => {
    const { exitCode, stderr } = run({ command: "ccgh", path: [bin, path] });

    expect({ exitCode, usage: stderr.includes("ccgh validate") }).toEqual({
      exitCode: 1,
      usage: true,
    });
  });

  it("hands over each argument as it was typed, and the exit code", async () => {
    await copyFile(join(bin, "ccgh.ps1"), join(plugin, "ccgh.ps1"));
    await writeFile(
      join(plugin, "ccgh"),
      "console.log(JSON.stringify(process.argv.slice(2)));\nprocess.exit(3);\n",
    );

    const { exitCode, stdout } = run({
      command: "ccgh 'b c' 'a|b' 'a&b' 'a^b' '%OS%' --to ready",
      path: [plugin, path],
    });

    expect(JSON.parse(stdout)).toEqual(["b c", "a|b", "a&b", "a^b", "%OS%", "--to", "ready"]);
    expect(exitCode).toBe(3);
  });

  it("fails when Bun is missing", () => {
    const { exitCode } = run({ command: "ccgh validate", path: [bin] });

    expect(exitCode).toBe(127);
  });
});
