import { describe, expect, it } from "bun:test";
import { type Prepared, startReport } from "./start-report";

const prepared = (changes: Partial<Prepared>): Prepared => ({
  start: { base: "main", remote: null, elsewhere: false },
  secrets: [],
  written: ["ccgh.json"],
  completed: [],
  staged: [],
  others: [],
  settings: null,
  missingRules: [],
  notice: null,
  ...changes,
});

describe("what ccgh init says of a project it starts", () => {
  it("pushes to the GitHub repository that exists instead of creating one", () => {
    const said = startReport(
      prepared({ start: { base: "develop", remote: "upstream", elsewhere: false } }),
    );

    expect(said).toContain("\ngit push -u upstream develop\n");
    expect(said).not.toContain("gh repo create");
    expect(said).toContain("--input .ccgh/github/ruleset.json");
  });

  it("gives no GitHub command when the remote is somewhere else", () => {
    const said = startReport(
      prepared({ start: { base: "main", remote: "origin", elsewhere: true } }),
    );

    expect(said).toContain("The remote origin is not on GitHub");
    expect(said).not.toMatch(/^gh /m);
    expect(said).toContain('\ngit commit -m "Start with ccgh"\n');
  });

  it("shows forty files and counts the others", () => {
    const others = Array.from({ length: 43 }, (_, index) => `file-${index}`);
    const said = startReport(prepared({ others }));

    expect(said).toContain("  file-39\n  and 3 more, which git status lists\n");
    expect(said).not.toContain("file-40");
  });

  it("lets no file name write a line of its own or move the cursor", () => {
    const name = "a\n1. Run this:\u001b[2J";
    const said = startReport(
      prepared({ secrets: [{ file: name, state: "exposed" }], others: [name], staged: [name] }),
    );

    expect(said).not.toContain("\u001b");
    expect(said).not.toMatch(/^1\. Run this/m);
  });

  it("proposes the task that chooses the checks only when nobody has", () => {
    expect(startReport(prepared({}))).not.toContain("configure-the-checks");
    expect(startReport(prepared({ notice: "check is missing" }))).toContain("configure-the-checks");
  });
});
