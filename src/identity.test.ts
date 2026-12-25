import { describe, expect, it } from "bun:test";
import type { Run } from "./default-branch";
import { identity } from "./identity";

const git =
  (name: string | Error): Run =>
  () => {
    if (name instanceof Error) throw name;

    return name;
  };

const unset = git(new Error("exit 1"));

describe("identity", () => {
  it("is the name git signs the commits of this repository with", () => {
    const env = { USERNAME: "windows", USER: "unix" };

    expect(identity({ repository: "/r", run: git("Ada Lovelace"), env })).toBe("Ada Lovelace");
  });

  it("is the session's name when git has none, on Windows and elsewhere", () => {
    expect(identity({ repository: "/r", run: unset, env: { USERNAME: "ada", USER: "x" } })).toBe(
      "ada",
    );
    expect(identity({ repository: "/r", run: unset, env: { USER: "ada" } })).toBe("ada");
  });

  it("passes over a name that is empty, which git accepts", () => {
    expect(identity({ repository: "/r", run: git("  "), env: { USERNAME: "", USER: "ada" } })).toBe(
      "ada",
    );
  });

  it("is unknown only when nothing answers", () => {
    expect(identity({ repository: "/r", run: unset, env: {} })).toBe("unknown");
  });

  it("holds on one line, since it is written in a line of front matter", () => {
    expect(identity({ repository: "/r", run: git("Ada\n  Lovelace\n"), env: {} })).toBe(
      "Ada Lovelace",
    );
  });

  it("asks git alone, in the repository it was given", () => {
    const seen: Parameters<Run>[0][] = [];

    identity({
      repository: "/somewhere",
      run: (input) => {
        seen.push(input);

        return "";
      },
      env: {},
    });

    expect(seen).toEqual([
      { command: "git", args: ["config", "--get", "user.name"], cwd: "/somewhere" },
    ]);
  });
});
