import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseBranch, configuration } from "./configuration";

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-configuration-"));
  await mkdir(join(root, ".git"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the configuration", () => {
  it("is empty when the repository has no ccgh.json", () => {
    expect(configuration({ from: root })).toEqual({});
  });

  it("is read from the repository root, from anywhere below it", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "check": ["bun run lint"] }', "utf8");
    await mkdir(join(root, "deep", "deeper"), { recursive: true });

    expect(configuration({ from: join(root, "deep", "deeper") }).check).toEqual(["bun run lint"]);
  });

  it("refuses a malformed file rather than returning an empty configuration", async () => {
    await writeFile(join(root, "ccgh.json"), "{ not json", "utf8");

    expect(() => configuration({ from: root })).toThrow(/ccgh\.json is not valid JSON/);
  });

  it("ignores keys it does not know, so a newer file does not break an older command", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "content": "x", "future": 1 }', "utf8");

    expect(configuration({ from: root }).content).toBe("x");
    expect(configuration({ from: root })).toMatchObject({ future: 1 });
  });

  // Every shape `ccgh init`, the README and this repository have written since the file existed:
  // validation must not turn any of them into an error.
  it("reads every ccgh.json ccgh has ever written", async () => {
    const written = [
      {},
      { action: "Hova25/ccgh-bridge@v1" },
      { action: "Hova25/ccgh-bridge@v1", language: { refuse: [] } },
      {
        check: ["bun run verify"],
        repository: "Hova25/ccgh-bridge",
        site: "https://hova25.github.io/ccgh-bridge",
        action: "./",
        language: { refuse: [] },
      },
      {
        content: "docs/ccgh-bridge",
        check: ["bun run lint"],
        language: { refuse: ["foo", "bar"] },
        title: "The harness",
        repository: "owner/name",
        site: "https://owner.github.io/name",
        action: "Hova25/ccgh-bridge@v1",
        base: "main",
        format: false,
      },
      { language: {} },
    ];

    for (const settings of written) {
      await writeFile(join(root, "ccgh.json"), JSON.stringify(settings), "utf8");

      expect(configuration({ from: root })).toEqual(settings);
    }
  });

  // Every reader took null for a missing key before the file was checked, so a file written by
  // hand with one kept working, and must still.
  it("reads a null value as a missing key", async () => {
    const nulls = {
      content: null,
      title: null,
      repository: null,
      site: null,
      action: null,
      base: null,
      check: null,
      format: null,
      language: null,
      commits: null,
    };

    await writeFile(join(root, "ccgh.json"), JSON.stringify(nulls), "utf8");
    expect(configuration({ from: root })).toStrictEqual({});

    await writeFile(join(root, "ccgh.json"), '{ "language": { "refuse": null } }', "utf8");
    expect(configuration({ from: root })).toStrictEqual({ language: {} });

    await writeFile(join(root, "ccgh.json"), '{ "commits": { "convention": null } }', "utf8");
    expect(configuration({ from: root })).toStrictEqual({ commits: {} });
    expect(baseBranch({ from: root })).toBe("main");
  });

  it("names the key whose value it cannot use", async () => {
    const refused: Array<[unknown, string]> = [
      [{ format: "yes" }, "ccgh.json: format must be true or false"],
      [{ content: 5 }, "ccgh.json: content must be a string"],
      [{ check: "bun run lint" }, "ccgh.json: check must be a list of commands"],
      [{ check: ["bun run lint", 3] }, "ccgh.json: check[1] must be a string"],
      [{ language: { refuse: "foo" } }, "ccgh.json: language.refuse must be a list of words"],
      [{ language: [] }, 'ccgh.json: language must be an object such as { "refuse": [] }'],
      [{ commits: { ci: "on" } }, "ccgh.json: commits.ci must be true or false"],
      [
        { commits: { convention: "Always" } },
        'ccgh.json: commits.convention must be true, false or "always"',
      ],
      [{ commits: true }, 'ccgh.json: commits must be an object such as { "ci": true }'],
      [[], "ccgh.json must hold an object"],
    ];

    for (const [settings, message] of refused) {
      await writeFile(join(root, "ccgh.json"), JSON.stringify(settings), "utf8");

      expect(() => configuration({ from: root }), JSON.stringify(settings)).toThrow(message);
    }
  });

  it.each(["c++", "a\\-b", "x]", "(pas", "["])(
    "refuses a word that is no expression: %s",
    async (word) => {
      const settings = { language: { refuse: ["pas", word] } };

      await writeFile(join(root, "ccgh.json"), JSON.stringify(settings), "utf8");

      expect(() => configuration({ from: root })).toThrow(
        `ccgh.json: language.refuse[1] ${JSON.stringify(word)} is not a valid regular expression: `,
      );
    },
  );

  it.each(["", "a|", "a*", "(?:)", "^", "$"])(
    "refuses a word that an empty text holds: %j",
    async (word) => {
      const settings = { language: { refuse: ["pas", word] } };

      await writeFile(join(root, "ccgh.json"), JSON.stringify(settings), "utf8");

      expect(() => configuration({ from: root })).toThrow(
        `ccgh.json: language.refuse[1] ${JSON.stringify(word)} matches an empty word: an entry has to match at least one character`,
      );
    },
  );

  it("keeps the words that are one", async () => {
    const refuse = ["été", "c'est", "e-mail", "etc.", "colou?r", "c\\+\\+"];

    await writeFile(join(root, "ccgh.json"), JSON.stringify({ language: { refuse } }), "utf8");

    expect(configuration({ from: root }).language?.refuse).toEqual(refuse);
  });

  it("names every key it cannot use at once, so one run shows all of them", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "format": "yes", "site": 1 }', "utf8");

    expect(() => configuration({ from: root })).toThrow(
      "ccgh.json: site must be a string; format must be true or false",
    );
  });
});

describe("the base branch", () => {
  it("is main when ccgh.json names none, so a repository adopted before the key keeps working", () => {
    expect(baseBranch({ from: root })).toBe("main");
  });

  it("is the one ccgh.json names", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "base": "trunk" }', "utf8");

    expect(baseBranch({ from: root })).toBe("trunk");
  });

  it("accepts the names branches usually have", async () => {
    for (const name of ["develop", "release/2.0", "v1.x", "team_a/feature-b", "next+1"]) {
      await writeFile(join(root, "ccgh.json"), JSON.stringify({ base: name }), "utf8");

      expect(baseBranch({ from: root })).toBe(name);
    }
  });

  // The name reaches shell commands and workflow YAML, so it is refused rather than escaped.
  it("refuses a base that is not a plain branch name", async () => {
    const refused = [
      "",
      "-x",
      "a b",
      "a\nb",
      "a]",
      "a;rm",
      "$(id)",
      "a..b",
      "a@{1}",
      "/a",
      "a/",
      "a//b",
      "a.lock",
      "a.",
      42,
    ];

    for (const name of refused) {
      await writeFile(join(root, "ccgh.json"), JSON.stringify({ base: name }), "utf8");

      expect(() => baseBranch({ from: root }), String(name)).toThrow(/ccgh\.json: base/);
    }
  });
});
