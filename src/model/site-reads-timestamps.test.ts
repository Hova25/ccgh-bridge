import { describe, expect, it } from "bun:test";
// The function Astro's content loader calls on every entry (astro/dist/content/utils.js), so
// this reads front matter exactly as the documentation site does, without building it.
import { parseFrontmatter } from "@astrojs/internal-helpers/frontmatter";
import { iterationSchema, taskSchema } from "./schemas";

const at = "2026-12-19T17:41:19.566Z";

const specification = (when: string): string =>
  [
    "---",
    "title: T",
    "status: ready",
    "validated_by: someone",
    `validated_at: ${when}`,
    "---",
    "",
  ].join("\n");

const task = (when: string): string =>
  [
    "---",
    "title: T",
    "order: 1",
    "github:",
    "  state: closed",
    `  merged_at: ${when}`,
    "---",
    "",
  ].join("\n");

describe("the documentation site", () => {
  it("reads an unquoted validation timestamp as the quoted one", () => {
    const read = (text: string) => iterationSchema.parse(parseFrontmatter(text).frontmatter);

    expect(read(specification(at)).validated_at).toEqual(
      read(specification(`"${at}"`)).validated_at,
    );
    expect(read(specification(at)).validated_at).toEqual(new Date(at));
  });

  it("reads an unquoted merge timestamp as the quoted one", () => {
    const read = (text: string) => taskSchema.parse(parseFrontmatter(text).frontmatter);

    expect(read(task(at)).github.merged_at).toEqual(new Date(at));
    expect(read(task(`'${at}'`)).github.merged_at).toEqual(new Date(at));
  });
});
