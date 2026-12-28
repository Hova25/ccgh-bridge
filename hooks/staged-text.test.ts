import { describe, expect, it } from "bun:test";
import { isText } from "./staged-text";

const content = "docs/ccgh-bridge";

describe("isText", () => {
  it.each(["README.md", "docs/guide/setup.md", "NOTES.MD", `${content}/app/index.md`])(
    "takes %s for text",
    (file) => {
      expect(isText({ file, content })).toBe(true);
    },
  );

  it("takes everything in the content directory for text, whatever its extension", () => {
    expect(isText({ file: `${content}/app/diagram.svg`, content })).toBe(true);
  });

  it.each([
    "src/a.ts",
    "app/src/main/java/A.kt",
    "native/src/lib.rs",
    "Cargo.toml",
    "build.gradle.kts",
    "biome.json",
    "Dockerfile",
    "LICENSE",
    "notes.txt",
    "page.mdx",
    "docs/ccgh-bridge-tools/run.sh",
  ])("does not take %s for text", (file) => {
    expect(isText({ file, content })).toBe(false);
  });
});
