---
title: Wait for the checks
order: 3
issue: 192
github:
  state: closed
  pr: 196
  merged_at: 2026-12-20T11:56:24Z
  synced_at: 2026-12-20T12:09:46.701Z
---

# Wait for the checks

`ccgh checks <number> [--timeout <minutes>]` puts the first two tasks to work: it asks `observe`
every 15 seconds, judges each answer with `verdictOf`, prints the report only when it changes,
and ends with the exit code of the specification: 0 passed, 1 failed, 2 time limit reached, 3 no
answer. It says passed only once two polls in a row, an interval apart, see it on the same
head, because GitHub lists the runs of one event one at a time; a pass first seen at the time
limit gets that second look. On 0 its last line is `head <sha>`, the commit it judged, which the
merge of task 4 names. Waiting is a task of its own because it carries what the pure parts do not: the time
limit, with a last look at the deadline itself; a failed request forgiven until three fail in a
row; the usage error before anything runs; and `gh` missing or signed out, answered with the
advice `ccgh doctor` already gives. The report goes to standard output, the rest to standard
error. Time and `gh` are handed in, as a `Clock` and a `Run`, so the tests wait for nothing and
reach nothing.

**Files**

- Create: `src/commands/checks.ts`
- Test: `src/commands/checks.test.ts`
- Modify: `src/commands/doctor.ts`
- Modify: `bin/ccgh`
- Modify: `README.md`

**Interfaces**

- Consumes: from tasks 1 and 2, `Observation`, `verdictOf`, `isPullNumber` and `observe` in
  `src/checks.ts`; from `src/default-branch.ts`, the existing `Run` and `shellRun`; from
  `src/commands/doctor.ts`, `ghFinding`, which this task exports.
- Produces:
  - the command `ccgh checks <number> [--timeout <minutes>]`, ending with 0, 1, 2 or 3 as the
    specification's table says, and printing `head <sha>` as its last line on 0;
  - in `src/commands/checks.ts`:
    - `type Clock = { now: () => number; sleep: (milliseconds: number) => Promise<void> }`
    - `const parseArguments: (argv: string[]) => { number: string; minutes: number } | null`
    - `const waitForChecks: (input: { look: () => Observation; clock: Clock; timeout: number; interval: number; out: (text: string) => void; err: (text: string) => void }) => Promise<number>`
    - `const checksCommand: (input: { argv: string[]; cwd: string; run: Run; clock: Clock; out: (text: string) => void; err: (text: string) => void }) => Promise<number>`
    - `const run: (input: { argv: string[]; cwd: string }) => Promise<number>`

- [ ] **Write the failing test**

`src/commands/checks.test.ts`:

```ts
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

  it("ends with 3 on a head commit the bridge pushed or a closed pull request", async () => {
    expect((await waited({ steps: [{ ...green, author: "github-actions[bot]" }] })).code).toBe(3);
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
```

- [ ] **Run it to verify it fails**

```bash
bun test src/commands/checks.test.ts
```

Expected: FAIL, `Cannot find module './checks'` from `src/commands/checks.test.ts`.

- [ ] **Write the implementation**

`src/commands/checks.ts`:

```ts
import { isPullNumber, type Observation, observe, verdictOf } from "../checks";
import { type Run, shellRun } from "../default-branch";
import { ghFinding } from "./doctor";

export type Clock = { now: () => number; sleep: (milliseconds: number) => Promise<void> };

const usage = "usage: ccgh checks <number> [--timeout <minutes>]\n";
const minute = 60_000;

export const parseArguments = (argv: string[]): { number: string; minutes: number } | null => {
  const [number = "", flag, value = "", ...extra] = argv;

  if (!isPullNumber(number)) return null;
  if (flag === undefined) return { number, minutes: 20 };
  if (flag !== "--timeout" || extra.length > 0 || !/^[0-9]+$/.test(value)) return null;

  const minutes = Number(value);

  return minutes >= 1 && minutes <= 120 ? { number, minutes } : null;
};

const exitCodes = { failed: 1, closed: 3, "bridge-head": 3 } as const;

export const waitForChecks = async ({
  look,
  clock,
  timeout,
  interval,
  out,
  err,
}: {
  look: () => Observation;
  clock: Clock;
  timeout: number;
  interval: number;
  out: (text: string) => void;
  err: (text: string) => void;
}): Promise<number> => {
  const deadline = clock.now() + timeout;
  let shown = "";
  let errors = 0;
  let passedOn: string | null = null;

  for (;;) {
    let seen: Observation | null = null;

    try {
      seen = look();
      errors = 0;
    } catch (error) {
      errors += 1;
      // A request can fail once on the network or a rate limit; three in a row is not a blip.
      if (errors === 3) {
        err(`ccgh checks: ${(error as Error).message}\n`);
        return 3;
      }
    }

    if (seen) {
      const verdict = verdictOf(seen);
      const text = verdict.lines.join("\n");

      if (text !== shown) out(`${text}\n`);
      shown = text;

      if (verdict.outcome === "passed") {
        // GitHub lists the runs of one event one at a time, so a first pass can come before a
        // run it has not listed yet; a second look, an interval later, must agree.
        if (passedOn === seen.pull.sha) {
          // The merge names this sha, so that a commit pushed after the verdict is not merged
          // unchecked.
          out(`head ${seen.pull.sha}\n`);
          return 0;
        }
        passedOn = seen.pull.sha;
      } else {
        passedOn = null;
        if (verdict.outcome !== "pending") return exitCodes[verdict.outcome];
      }
    }

    const left = deadline - clock.now();

    if (left <= 0 && passedOn === null) {
      err(`ccgh checks: the ${Math.round(timeout / minute)}-minute time limit was reached\n`);
      return 2;
    }

    await clock.sleep(passedOn === null ? Math.min(interval, left) : interval);
  }
};

export const checksCommand = async ({
  argv,
  cwd,
  run,
  clock,
  out,
  err,
}: {
  argv: string[];
  cwd: string;
  run: Run;
  clock: Clock;
  out: (text: string) => void;
  err: (text: string) => void;
}): Promise<number> => {
  const parsed = parseArguments(argv);

  if (!parsed) {
    err(usage);
    return 3;
  }

  const gh = ghFinding({ run, cwd });

  if (gh.verdict !== "ok") {
    err(`ccgh checks: ${gh.text}\n`);
    return 3;
  }

  return waitForChecks({
    look: () => observe({ run, cwd, number: parsed.number }),
    clock,
    timeout: parsed.minutes * minute,
    interval: 15_000,
    out,
    err,
  });
};

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

export const run = ({ argv, cwd }: { argv: string[]; cwd: string }): Promise<number> =>
  checksCommand({
    argv,
    cwd,
    run: shellRun,
    clock: realClock,
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
```

In `src/commands/doctor.ts`, export the finding about `gh`, so that both commands give the same
advice:

```ts
export const ghFinding = ({ run, cwd }: { run: Run; cwd: string }): Finding => {
```

In `bin/ccgh`, import the command after `bridge`:

```ts
import { run as checks } from "../src/commands/checks";
```

add it to `commands` after `doctor`:

```ts
  checks,
```

and to `usage` after the line of `ccgh doctor`:

```ts
  "  ccgh checks <number> [--timeout <minutes>]",
```

In `README.md`, after the paragraph that ends "The generated workflows do not yet pass another
token to the action.", add:

```markdown
`ccgh checks <number>` only reads: it waits for the checks of a pull request's head commit, at
least one workflow run of the pull request itself among them, and exits 0 when every check that
ran passed, printing the commit it judged, 1 when one failed, 2 when its time limit
(`--timeout`, 20 minutes by default) is reached first, and 3 when it cannot answer, a head
commit the bridge pushed included, since the checks that matter do not run on it.
`/ccgh:validate-iteration` merges only on 0, and only that commit.
```

- [ ] **Run the tests to verify they pass**

```bash
bun test src/commands/checks.test.ts
bun run verify
bun bin/ccgh checks <the number of a merged pull request>
```

Expected: PASS, 12 tests in `src/commands/checks.test.ts`, then `verify` exits 0. The last
command reaches GitHub, prints `pull request #<number> is closed: nothing to wait for` and exits 3.

- [ ] **Commit**

```bash
git add src/commands/checks.ts src/commands/checks.test.ts src/commands/doctor.ts bin/ccgh README.md
git commit -m "Wait for a pull request's checks with ccgh checks"
```
