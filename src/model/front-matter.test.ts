import { describe, expect, it } from "bun:test";
import { parseFrontMatter, patchFrontMatter, scalar } from "./front-matter";

const at = "2026-12-19T17:41:19.566Z";
const document = (lines: string[], body = "Body, kept byte for byte.\n"): string =>
  ["---", ...lines, "---", body].join("\n");

describe("parseFrontMatter", () => {
  it("reads an unquoted timestamp as the string it was written as", () => {
    expect(parseFrontMatter(document([`when: ${at}`])).data.when).toBe(at);
  });

  it("reads a quoted timestamp as the same string, so files written before stay valid", () => {
    expect(parseFrontMatter(document([`when: "${at}"`])).data.when).toBe(at);
    expect(parseFrontMatter(document([`when: '${at}'`])).data.when).toBe(at);
  });

  it("reads a day as a string too, never as a Date", () => {
    expect(parseFrontMatter(document(["date: 2026-09-21"])).data.date).toBe("2026-09-21");
  });

  it.each([
    ["nothing", []],
    ["only a comment", ["# nothing yet"]],
  ])("reads a front matter that holds %s as empty", (_, lines) => {
    expect(parseFrontMatter(document(lines)).data).toEqual({});
  });

  it("returns the body without the front matter", () => {
    expect(parseFrontMatter(document(["title: T"])).content).toBe("Body, kept byte for byte.\n");
  });
});

describe("patchFrontMatter", () => {
  it("rewrites only the keys it is given and leaves every other line as it was", () => {
    const text = document([
      "title: 'Quoted: the way the host formatter left it'",
      "summary: A line much longer than eighty characters, which js-yaml would fold if it dumped it again",
      "status: draft",
    ]);

    expect(patchFrontMatter({ text, set: { status: "ready" } })).toBe(
      text.replace("status: draft", "status: ready"),
    );
  });

  it("writes a timestamp without quotes", () => {
    const text = document(["status: draft"]);

    expect(patchFrontMatter({ text, set: { when: at } })).toBe(
      document(["status: draft", `when: ${at}`]),
    );
  });

  it("appends an absent key before the closing fence, in the order given", () => {
    const text = document(["title: T"]);

    expect(patchFrontMatter({ text, set: { a: 1, b: null } })).toBe(
      document(["title: T", "a: 1", "b: null"]),
    );
  });

  it("replaces a nested mapping and a sequence as a whole", () => {
    const text = document([
      "title: T",
      "github:",
      "  state: null",
      "  pr: null",
      "list:",
      "- a",
      "- b",
      "",
      "after: kept",
    ]);
    const patched = patchFrontMatter({
      text,
      set: { github: { state: "closed", pr: 7 }, list: ["c"] },
    });

    expect(patched).toBe(
      document([
        "title: T",
        "github:",
        "  state: closed",
        "  pr: 7",
        "list:",
        "  - c",
        "",
        "after: kept",
      ]),
    );
  });

  it("removes a key set to undefined", () => {
    const text = document(["title: T", "gone: yes"]);

    expect(patchFrontMatter({ text, set: { gone: undefined } })).toBe(document(["title: T"]));
  });

  it("quotes with double quotes only a value that needs quotes", () => {
    const text = document(["title: T"]);

    expect(patchFrontMatter({ text, set: { by: "a: b" } })).toBe(
      document(["title: T", 'by: "a: b"']),
    );
  });

  // ccgh reads these as text, and a YAML 1.1 reader as a boolean or a number of seconds.
  it.each(["yes", "No", "on", "OFF", "y", "12:30:45"])("quotes %s", (word) => {
    expect(patchFrontMatter({ text: document(["title: T"]), set: { by: word } })).toBe(
      document(["title: T", `by: "${word}"`]),
    );
  });

  it("leaves a day without quotes", () => {
    expect(patchFrontMatter({ text: document(["title: T"]), set: { day: "2026-12-26" } })).toBe(
      document(["title: T", "day: 2026-12-26"]),
    );
  });

  // Three dashes at the start of a line would close the front matter, and three dots end a document.
  it.each([
    ["a value", (mark: string) => mark],
    ["an item of a list", (mark: string) => ["a", mark]],
    ["an item of a list inside a list", (mark: string) => [[mark]]],
    ["a value of a mapping", (mark: string) => ({ a: mark, b: { c: [mark] } })],
    ["the first line of a text", (mark: string) => `${mark}\nb`],
    ["a line of a text", (mark: string) => `a\n${mark}\nb`],
    ["the last line of a text", (mark: string) => `a\n${mark}\n`],
    ["a line of a text in a list", (mark: string) => [`a\n${mark}\nb`]],
    ["a line of a text in a mapping", (mark: string) => ({ a: { b: `a\n${mark}` } })],
  ])("never puts a mark that ends it at the start of a line, as %s", (_, shape) => {
    for (const mark of ["---", "..."]) {
      for (const newline of ["\n", "\r\n"]) {
        const text = document(["title: T"]).replaceAll("\n", newline);
        const patched = patchFrontMatter({ text, set: { value: shape(mark) } });
        const marks = patched.split(newline).filter((line) => /^(---|\.\.\.)/.test(line));

        expect(marks).toEqual(["---", "---"]);
        expect(parseFrontMatter(patched).data).toEqual({ title: "T", value: shape(mark) });
        expect(parseFrontMatter(patched).content).toBe(`Body, kept byte for byte.${newline}`);
      }
    }
  });

  it("never folds a long value", () => {
    const long = "word ".repeat(30).trim();
    const patched = patchFrontMatter({ text: document(["title: T"]), set: { long } });

    expect(patched).toContain(`long: ${long}\n`);
  });

  it("keeps Windows line endings", () => {
    const text = "---\r\ntitle: T\r\nstatus: draft\r\n---\r\nBody\r\n";

    expect(patchFrontMatter({ text, set: { status: "ready" } })).toBe(
      "---\r\ntitle: T\r\nstatus: ready\r\n---\r\nBody\r\n",
    );
  });

  it("refuses a front matter it cannot patch line by line rather than corrupt it", () => {
    const text = document(["first: &shared 1", "second: *shared"]);

    expect(() => patchFrontMatter({ text, set: { first: 2 } })).toThrow(
      "the front matter has a shape this writer cannot patch line by line",
    );
  });

  it("refuses a file with no front matter", () => {
    expect(() => patchFrontMatter({ text: "Just a body.\n", set: { a: 1 } })).toThrow(
      /no front matter/,
    );
  });
});

describe("scalar", () => {
  it.each([
    "---",
    "<<",
    "0o7",
    "0x1F",
    "1_000",
    "null",
    "~",
    "",
    "- a",
    "# a",
    "a: b",
    "a #b",
    "é",
    "it's",
    'say "x"',
  ])("writes %p so that it is read back as the same text", (text) => {
    const { data } = parseFrontMatter(document(["list:", `  - ${scalar(text)}`]));

    expect(data).toEqual({ list: [text] });
  });
});
