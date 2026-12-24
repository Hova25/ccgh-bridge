import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

const { scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  scripts: Record<string, string>;
};

const commands = Object.entries(scripts).flatMap(([name, script]) =>
  script.split(/&&|\|\||[;|]/).map((command) => ({ name, command: command.trim() })),
);

const isFile = (path: string): boolean => existsSync(path) && statSync(path).isFile();

// `biome` or `tsc` alone goes through an unsigned program that `bun install` writes anew in every
// node_modules/.bin on Windows. Smart App Control judges each new copy, and refuses it when it gets
// no answer about it: the checks then run in the clone and in none of its worktrees.
describe("the scripts of package.json", () => {
  it.each(commands)("$name starts Bun itself, not a launcher: $command", ({ command }) => {
    const [program, target = "", script = ""] = command.split(/\s+/);

    expect(program).toBe("bun");

    if (target === "test") return;

    if (target === "run") {
      expect(Object.keys(scripts)).toContain(script);
      return;
    }

    // A path, so that a tool that moves its entry fails here, by name, rather than in a hook.
    expect(target).toStartWith("node_modules/");
    expect(isFile(join(root, target))).toBe(true);
  });
});
