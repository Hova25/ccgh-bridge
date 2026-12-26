import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CORE_SCHEMA, load } from "js-yaml";
import { patchFrontMatter } from "../src/model/front-matter";
import { loadContent } from "../src/model/load";

const root = fileURLToPath(new URL("../docs/ccgh-bridge", import.meta.url));
const documents = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".md"))
  .map((file) => file.replaceAll("\\", "/"))
  .sort();

// A second reading, which shares nothing with ccgh's own but the YAML parser.
const readByHand = (file: string) => {
  const lines = readFileSync(join(root, file), "utf8").replaceAll("\r\n", "\n").split("\n");
  const end = lines.indexOf("---", 1);

  return {
    file,
    data: load(lines.slice(1, end).join("\n"), { schema: CORE_SCHEMA }) as Record<string, unknown>,
    body: lines.slice(end + 1).join("\n"),
  };
};

describe("the documents of this repository", () => {
  it("are all read, front matter and body, as they are written", async () => {
    const { entries, unknown, unreadable } = await loadContent(root);
    const read = entries
      .map(({ location, data, body }) => ({ file: location.file, data, body }))
      .sort((one, other) => (one.file < other.file ? -1 : 1));

    expect(documents.length).toBeGreaterThan(0);
    expect({ unknown, unreadable }).toEqual({ unknown: [], unreadable: [] });
    expect(read).toEqual(documents.map(readByHand));
  });

  it("are all written back byte for byte when nothing in them changes", () => {
    for (const file of documents) {
      const text = readFileSync(join(root, file), "utf8");
      const added = patchFrontMatter({ text, set: { probe: "a: b" } });

      expect(patchFrontMatter({ text, set: {} })).toBe(text);
      expect(added).not.toBe(text);
      expect(patchFrontMatter({ text: added, set: { probe: undefined } })).toBe(text);
    }
  });
});
