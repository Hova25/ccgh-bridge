import { describe, expect, it } from "bun:test";
import { textAfter } from "./text-after";

describe("the text a call leaves", () => {
  it("is the one a write gives, whatever the file held", () => {
    expect(textAfter({ call: { content: "new" }, before: "old" })).toBe("new");
    expect(textAfter({ call: { content: "" }, before: "old" })).toBe("");
  });

  it("is the file with the first match replaced, or every one when asked", () => {
    const call = { old_string: "a", new_string: "b" };

    expect(textAfter({ call, before: "a a" })).toBe("b a");
    expect(textAfter({ call: { ...call, replace_all: true }, before: "a a" })).toBe("b b");
  });

  it("takes the new text as it is, signs of a replacement included", () => {
    const call = { old_string: "a", new_string: "$& $1 $$" };

    expect(textAfter({ call, before: "a" })).toBe("$& $1 $$");
    expect(textAfter({ call: { ...call, replace_all: true }, before: "a" })).toBe("$& $1 $$");
  });

  it("finds lines that end as Windows ends them", () => {
    const call = { old_string: "a\nb", new_string: "c" };

    expect(textAfter({ call, before: "a\r\nb\r\n" })).toBe("c\n");
  });

  it("is the new text when an edit creates the file", () => {
    expect(textAfter({ call: { old_string: "", new_string: "new" }, before: "" })).toBe("new");
  });

  it("is unknown when the text to replace is not there", () => {
    expect(textAfter({ call: { old_string: "x", new_string: "y" }, before: "a" })).toBeNull();
    expect(textAfter({ call: { old_string: "", new_string: "y" }, before: "a" })).toBeNull();
  });
});
