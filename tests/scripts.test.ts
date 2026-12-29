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
    expect(target).toMatch(/^(node_modules|scripts)\//);
    expect(isFile(join(root, target))).toBe(true);
  });

  // The lockfile keeps the versions it holds, whatever their age: this decides what may enter it.
  // Bun reads "7d" only since 1.4.4. An older one, such as Dependabot's, then refuses the whole file.
  it("lets no version younger than seven days into the lockfile", () => {
    const settings = Bun.TOML.parse(readFileSync(join(root, "bunfig.toml"), "utf8")) as {
      install?: { minimumReleaseAge?: number; minimumReleaseAgeExcludes?: string[] };
    };

    expect(settings.install).toEqual({ minimumReleaseAge: 7 * 24 * 60 * 60 });
  });

  // Bun stops a test after 5 seconds unless told otherwise, and takes no such setting from
  // bunfig.toml: it ignores the key without a word. An Intel Mac needs more for what passes in 2.
  it("give each test of the suite 30 seconds, whichever script runs it", () => {
    const suite = Object.entries(scripts).filter(([, command]) =>
      /\bbun test(?! \.\/)/.test(command),
    );

    expect(suite).toEqual([["test", "bun test --timeout 30000"]]);
    expect(scripts.verify).toEndWith("&& bun run test --pass-with-no-tests");
  });
});
