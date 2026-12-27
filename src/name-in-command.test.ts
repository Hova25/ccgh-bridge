import { describe, expect, it } from "bun:test";
import { nameInCommand } from "./name-in-command";

describe("nameInCommand", () => {
  it("shows a plain name as it is", () => {
    for (const name of ["origin", "my-fork", "team/fork", "v1.2_x+y"]) {
      expect(nameInCommand({ name, placeholder: "remote" })).toBe(name);
    }
  });

  it("puts the placeholder in place of a name a shell would read as more than a name", () => {
    const trapped = [
      "up;id",
      "up$(id)",
      "up`id`",
      "up&id",
      "up|id",
      "up>x",
      "up'id",
      'up"id',
      "up id",
      "up\nid",
      "$HOME",
      "%PATH%",
      "@args",
      "--exec=id",
      "",
    ];

    for (const name of trapped) {
      expect(nameInCommand({ name, placeholder: "remote" })).toBe("<remote>");
    }
  });
});
