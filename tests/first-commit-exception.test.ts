import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const exception =
  "the first commit of a repository that has none, alone in its command, confirmed by a human";

describe("the exception to a change needing an iteration or a fix", () => {
  for (const file of ["README.md", "src/templates/claude-md.md", "CLAUDE.md"]) {
    it(`is written word for word in ${file}, with what escapes CI`, () => {
      const text = readFileSync(join(import.meta.dir, "..", file), "utf8").replace(/\s+/g, " ");

      expect(text).toContain(exception);
      expect(text).toContain("only a ruleset prevents");
    });
  }
});
