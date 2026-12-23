import { describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { hasExitStatus, messageOf } from "./errors";

const root = join(import.meta.dir, "..");

const sources = async (directory: string): Promise<string[]> => {
  const entries = await readdir(join(root, directory), { recursive: true, withFileTypes: true });

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name));
};

describe("messageOf", () => {
  it("reads the message of an Error", () => {
    expect(messageOf(new Error("HTTP 502"))).toBe("HTTP 502");
    expect(messageOf(new TypeError("not a function"))).toBe("not a function");
  });

  // A throw can carry anything; casting it to Error read `undefined` and printed that.
  it("says what was thrown when it is not an Error", () => {
    expect(messageOf("gh: not found")).toBe("gh: not found");
    expect(messageOf(42)).toBe("42");
    expect(messageOf(undefined)).toBe("undefined");
    expect(messageOf({ code: "ENOENT" })).toBe('{"code":"ENOENT"}');
  });

  it("is the only way the code reads an error's message", async () => {
    const files = [...(await sources("src")), ...(await sources("hooks"))];
    // Built rather than written, so that this file does not find itself.
    const ways = [["as", "Error)"].join(" "), ["instanceof", "Error", "?"].join(" ")];
    const casting = [];

    for (const file of files) {
      const text = await readFile(file, "utf8");

      if (!file.endsWith("errors.ts") && ways.some((way) => text.includes(way))) {
        casting.push(file);
      }
    }

    expect(casting).toEqual([]);
  });
});

describe("hasExitStatus", () => {
  it("accepts what execFileSync throws when the command ran and failed", () => {
    const thrown = Object.assign(new Error("Command failed"), { status: 1 });

    expect(hasExitStatus(thrown)).toBe(true);
  });

  it("refuses a command that never exited, whose status is null", () => {
    expect(hasExitStatus(Object.assign(new Error("ENOENT"), { status: null }))).toBe(false);
    expect(hasExitStatus(new Error("no status at all"))).toBe(false);
  });

  it("refuses what is not an Error", () => {
    for (const thrown of [null, undefined, "1", 1, { status: 1 }]) {
      expect(hasExitStatus(thrown)).toBe(false);
    }
  });
});
