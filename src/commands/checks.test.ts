import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { Observation } from "../checks";
import type { Run } from "../default-branch";
import { type Clock, checksCommand, parseArguments, waitForChecks } from "./checks";

const sha = "0123456789abcdef0123456789abcdef01234567";
const open = { number: 162, state: "open", sha };
const nothing = {
  author: "tropi83",
  checkRuns: [],
  workflowRuns: [],
  statuses: [],
  truncated: false,
};
const registeredNothing: Observation = { pull: open, ...nothing };
const running: Observation = {
  pull: open,
  ...nothing,
  checkRuns: [{ name: "validate", status: "in_progress", conclusion: null, url: "u", suite: 1 }],
};
const green: Observation = {
  pull: open,
  ...nothing,
  checkRuns: [{ name: "validate", status: "completed", conclusion: "success", url: "u", suite: 1 }],
  workflowRuns: [
    {
      name: "ccgh-validate",
      status: "completed",
      conclusion: "success",
      url: "w",
      actor: "tropi83",
      suite: 1,
      event: "pull_request",
    },
  ],
};
const red: Observation = {
  pull: open,
  ...nothing,
  checkRuns: [{ name: "validate", status: "completed", conclusion: "failure", url: "u", suite: 1 }],
};

const scripted = (steps: (Observation | Error)[]) => {
  let index = 0;

  return () => {
    const step = steps[Math.min(index, steps.length - 1)] as Observation | Error;

    index += 1;
    if (step instanceof Error) throw step;

    return step;
  };
};

const fakeClock = (): Clock & { slept: number[] } => {
  let time = 0;
  const slept: number[] = [];

  return {
    slept,
    now: () => time,
    sleep: async (milliseconds) => {
      slept.push(milliseconds);
      time += milliseconds;
    },
  };
};

const waited = async ({
  steps,
  timeout = 60_000,
  interval = 15_000,
}: {
  steps: (Observation | Error)[];
  timeout?: number;
  interval?: number;
}) => {
  const clock = fakeClock();
  const out: string[] = [];
  const err: string[] = [];
  const code = await waitForChecks({
    look: scripted(steps),
    clock,
    timeout,
    interval,
    out: (text) => out.push(text),
    err: (text) => err.push(text),
  });

  return { code, out, err, slept: clock.slept };
};

describe("parseArguments", () => {
  it("takes a pull request number and an optional time limit in minutes", () => {
    expect(parseArguments(["162"])).toEqual({ number: "162", minutes: 20 });
    expect(parseArguments(["162", "--timeout", "5"])).toEqual({ number: "162", minutes: 5 });
  });

  it("refuses anything else", () => {
    for (const argv of [
      [],
      ["abc"],
      ["0"],
      ["162", "--timeout"],
      ["162", "--timeout", "0"],
      ["162", "--timeout", "121"],
      ["162", "--timeout", "1.5"],
      ["162", "--wait", "5"],
      ["162", "--timeout", "5", "extra"],
    ]) {
      expect(parseArguments(argv)).toBeNull();
    }
  });
});

describe("waitForChecks", () => {
  it("waits until the checks pass, prints a line only when the state changes, then the head", async () => {
    const { code, out, err, slept } = await waited({
      steps: [registeredNothing, running, running, green],
    });

    expect(code).toBe(0);
    expect(out).toEqual([
      "waiting  no check registered on 0123456 yet\n",
      "waiting  validate: in_progress\n",
      "passed  validate: success\n",
      `head ${sha}\n`,
    ]);
    expect(err).toEqual([]);
    expect(slept).toEqual([15_000, 15_000, 15_000, 15_000]);
  });

  it("says passed only when two looks in a row see it on the same head", async () => {
    const other = "fedcba9876543210fedcba9876543210fedcba98";
    const greenOnOther: Observation = { ...green, pull: { ...open, sha: other } };
    const { code, out, slept } = await waited({
      steps: [green, running, green, greenOnOther, greenOnOther],
      timeout: 120_000,
    });

    expect(code).toBe(0);
    expect(out).toEqual([
      "passed  validate: success\n",
      "waiting  validate: in_progress\n",
      "passed  validate: success\n",
      `head ${other}\n`,
    ]);
    expect(slept).toEqual([15_000, 15_000, 15_000, 15_000]);
  });

  it("looks once more after the time limit to confirm a pass seen at the limit", async () => {
    const { code, slept } = await waited({ steps: [running, running, green], timeout: 30_000 });

    expect(code).toBe(0);
    expect(slept).toEqual([15_000, 15_000, 15_000]);
  });

  it("ends at once with 1 when a check fails, and prints no head to merge", async () => {
    const { code, out, slept } = await waited({ steps: [red] });

    expect(code).toBe(1);
    expect(out).toEqual(["failed  validate: failure u\n"]);
    expect(slept).toEqual([]);
  });

  it("ends with 0 on a head commit the bridge pushed once its checks passed", async () => {
    const pushed = { ...green, author: "github-actions[bot]" };

    expect((await waited({ steps: [pushed, pushed] })).code).toBe(0);
  });

  it("ends with 3 on one whose checks did not run, or on a closed pull request", async () => {
    const pushed = { ...green, author: "github-actions[bot]", checkRuns: [], workflowRuns: [] };

    expect((await waited({ steps: [pushed] })).code).toBe(3);
    expect((await waited({ steps: [{ ...green, pull: { ...open, state: "closed" } }] })).code).toBe(
      3,
    );
  });

  it("ends with 2 at the time limit, after a last look at the deadline itself", async () => {
    const { code, err, slept } = await waited({
      steps: [running],
      timeout: 60_000,
      interval: 25_000,
    });

    expect(code).toBe(2);
    expect(slept).toEqual([25_000, 25_000, 10_000]);
    expect(err).toEqual(["ccgh checks: the 1-minute time limit was reached\n"]);
  });

  it("forgives failed requests, unless three fail in a row", async () => {
    const blip = new Error("HTTP 502");

    expect((await waited({ steps: [blip, blip, green] })).code).toBe(0);
    expect(
      (await waited({ steps: [blip, blip, running, blip, blip, green], timeout: 120_000 })).code,
    ).toBe(0);

    const { code, err } = await waited({ steps: [blip, blip, blip] });

    expect(code).toBe(3);
    expect(err).toEqual(["ccgh checks: HTTP 502\n"]);
  });
});

describe("checksCommand", () => {
  const called = (answer: (args: string[]) => string) => {
    const calls: string[][] = [];
    const run: Run = ({ command, args }) => {
      calls.push([command, ...args]);

      return answer(args);
    };

    return { run, calls };
  };

  const commanded = async ({ argv, run }: { argv: string[]; run: Run }) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await checksCommand({
      argv,
      cwd: "/repo",
      run,
      clock: fakeClock(),
      out: (text) => out.push(text),
      err: (text) => err.push(text),
    });

    return { code, out, err };
  };

  it("prints its usage and ends with 3 on a number that is not one, before running anything", async () => {
    const { run, calls } = called(() => "");
    const { code, err } = await commanded({ argv: ["12;rm"], run });

    expect(code).toBe(3);
    expect(err).toEqual(["usage: ccgh checks <number> [--timeout <minutes>]\n"]);
    expect(calls).toEqual([]);
  });

  it("ends with 3 and the advice ccgh doctor gives when gh is missing", async () => {
    const { run } = called(() => {
      throw new Error("gh: command not found");
    });
    const { code, err } = await commanded({ argv: ["162"], run });

    expect(code).toBe(3);
    expect(err).toEqual([
      "ccgh checks: gh is not installed; install it from https://cli.github.com\n",
    ]);
  });
});

describe("ccgh checks", () => {
  it("is a command of bin/ccgh", () => {
    const bin = join(import.meta.dir, "..", "..", "bin", "ccgh");
    const result = spawnSync(process.execPath, [bin, "checks", "12;rm"], { encoding: "utf8" });

    expect(result.status).toBe(3);
    expect(result.stderr).toBe("usage: ccgh checks <number> [--timeout <minutes>]\n");
  });
});
