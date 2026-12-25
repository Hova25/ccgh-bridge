import { describe, expect, it } from "bun:test";
import { detectBase, type Run, shellRun } from "./default-branch";

const answering =
  (answers: Record<string, string | Error>): Run =>
  ({ command }) => {
    const answer = answers[command] ?? new Error(`${command} is not here`);

    if (answer instanceof Error) throw answer;

    return answer;
  };

describe("shellRun", () => {
  it("gives up on a command that outlasts the time it is given", () => {
    const from = performance.now();

    expect(() =>
      shellRun({
        command: process.execPath,
        args: ["-e", "setTimeout(() => {}, 20_000)"],
        cwd: import.meta.dir,
        timeout: 300,
      }),
    ).toThrow();
    expect(performance.now() - from).toBeLessThan(10_000);
  });
});

describe("detectBase", () => {
  it("reads the branch origin/HEAD points at", () => {
    expect(detectBase({ repository: "/r", run: answering({ git: "origin/trunk" }) })).toBe("trunk");
  });

  it("asks GitHub when the clone has no origin/HEAD", () => {
    const run = answering({ git: new Error("not a symbolic ref"), gh: "master" });

    expect(detectBase({ repository: "/r", run })).toBe("master");
  });

  it("answers null rather than guess when neither can tell", () => {
    const run = answering({ git: new Error("no"), gh: new Error("not signed in") });

    expect(detectBase({ repository: "/r", run })).toBeNull();
  });

  it("answers null when GitHub answers nothing", () => {
    const run = answering({ git: new Error("no"), gh: "" });

    expect(detectBase({ repository: "/r", run })).toBeNull();
  });

  it("ignores an answer that is not a plain branch name, rather than pass it on", () => {
    expect(
      detectBase({ repository: "/r", run: answering({ git: "origin/-x", gh: "a b" }) }),
    ).toBeNull();
    expect(
      detectBase({ repository: "/r", run: answering({ git: "origin/$(id)", gh: "trunk" }) }),
    ).toBe("trunk");
  });

  it("asks in the repository it was given", () => {
    const seen: string[] = [];

    detectBase({
      repository: "/somewhere",
      run: ({ cwd }) => {
        seen.push(cwd);
        return "origin/main";
      },
    });

    expect(seen).toEqual(["/somewhere"]);
  });
});
