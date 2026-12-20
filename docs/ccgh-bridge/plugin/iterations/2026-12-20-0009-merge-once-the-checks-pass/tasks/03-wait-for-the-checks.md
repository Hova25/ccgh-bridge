---
title: Wait for the checks
order: 3
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Wait for the checks

`ccgh checks <number> [--timeout <minutes>]` puts the first two tasks to work: it asks `observe`
every 15 seconds, judges each answer with `verdictOf`, prints the report only when it changes,
and ends with the exit code of the specification: 0 passed, 1 failed, 2 time limit reached, 3 no
answer. Waiting is a task of its own because it carries what the pure parts do not: the time
limit, a failed request forgiven until three fail in a row, the usage error before any request,
and `gh` missing or signed out, answered with the advice `ccgh doctor` already gives. Time is
handed in as a `Clock`, so the tests wait for nothing.

**Files**

- Create: `src/commands/checks.ts`
- Test: `src/commands/checks.test.ts`
- Modify: `src/commands/doctor.ts`
- Modify: `bin/ccgh`
- Modify: `README.md`

**Interfaces**

- Consumes: from tasks 1 and 2, `Observation`, `verdictOf`, `isPullNumber` and `observe` in
  `src/checks.ts`; from `src/default-branch.ts`, the existing `shellRun`; from
  `src/commands/doctor.ts`, `ghFinding`, which this task exports.
- Produces:
  - the command `ccgh checks <number> [--timeout <minutes>]`, ending with 0, 1, 2 or 3 as the
    specification's table says;
  - in `src/commands/checks.ts`:
    - `type Clock = { now: () => number; sleep: (milliseconds: number) => Promise<void> }`
    - `const parseArguments: (argv: string[]) => { number: string; minutes: number } | null`
    - `const waitForChecks: (input: { look: () => Observation; clock: Clock; timeout: number; interval: number; write: (text: string) => void }) => Promise<number>`
    - `const run: (input: { argv: string[]; cwd: string }) => Promise<number>`

- [ ] **Write the failing test**

`src/commands/checks.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { Observation } from "../checks";
import { type Clock, parseArguments, waitForChecks } from "./checks";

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
}: {
  steps: (Observation | Error)[];
  timeout?: number;
}) => {
  const clock = fakeClock();
  const written: string[] = [];
  const code = await waitForChecks({
    look: scripted(steps),
    clock,
    timeout,
    interval: 15_000,
    write: (text) => written.push(text),
  });

  return { code, written, slept: clock.slept };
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
  it("waits until the checks pass, and prints a line only when the state changes", async () => {
    const { code, written, slept } = await waited({
      steps: [registeredNothing, running, running, green],
    });

    expect(code).toBe(0);
    expect(written).toEqual([
      `waiting  no check registered on 0123456 yet\n`,
      "waiting  validate: in_progress\n",
      "passed  validate: success\n",
    ]);
    expect(slept).toEqual([15_000, 15_000, 15_000]);
  });

  it("ends at once with 1 when a check fails", async () => {
    const { code, slept } = await waited({ steps: [red] });

    expect(code).toBe(1);
    expect(slept).toEqual([]);
  });

  it("ends with 3 on a head commit the bridge pushed or a closed pull request", async () => {
    expect((await waited({ steps: [{ ...green, author: "github-actions[bot]" }] })).code).toBe(3);
    expect((await waited({ steps: [{ ...green, pull: { ...open, state: "closed" } }] })).code).toBe(
      3,
    );
  });

  it("ends with 2 when the time limit is reached while checks still run", async () => {
    const { code, written } = await waited({ steps: [running], timeout: 60_000 });

    expect(code).toBe(2);
    expect(written.at(-1)).toBe("ccgh checks: the 1-minute time limit was reached\n");
  });

  it("forgives a failed request, but not three in a row", async () => {
    const blip = new Error("HTTP 502");

    expect((await waited({ steps: [blip, blip, green] })).code).toBe(0);

    const { code, written } = await waited({ steps: [blip, blip, blip] });

    expect(code).toBe(3);
    expect(written).toEqual(["ccgh checks: HTTP 502\n"]);
  });
});

describe("ccgh checks", () => {
  it("prints its usage and ends with 3 on a number that is not one, before reaching GitHub", () => {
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
import { shellRun } from "../default-branch";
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

const exitCodes = { passed: 0, failed: 1, closed: 3, "bridge-head": 3 } as const;

export const waitForChecks = async ({
  look,
  clock,
  timeout,
  interval,
  write,
}: {
  look: () => Observation;
  clock: Clock;
  timeout: number;
  interval: number;
  write: (text: string) => void;
}): Promise<number> => {
  const deadline = clock.now() + timeout;
  let shown = "";
  let errors = 0;

  for (;;) {
    try {
      const verdict = verdictOf(look());
      const text = verdict.lines.join("\n");

      errors = 0;
      if (text !== shown) write(`${text}\n`);
      shown = text;
      if (verdict.outcome !== "pending") return exitCodes[verdict.outcome];
    } catch (error) {
      errors += 1;
      // A request can fail once on the network or a rate limit; three in a row is not a blip.
      if (errors === 3) {
        write(`ccgh checks: ${(error as Error).message}\n`);
        return 3;
      }
    }

    if (clock.now() >= deadline) {
      write(`ccgh checks: the ${Math.round(timeout / minute)}-minute time limit was reached\n`);
      return 2;
    }

    await clock.sleep(interval);
  }
};

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

export const run = async ({ argv, cwd }: { argv: string[]; cwd: string }): Promise<number> => {
  const parsed = parseArguments(argv);

  if (!parsed) {
    process.stderr.write(usage);
    return 3;
  }

  const gh = ghFinding({ run: shellRun, cwd });

  if (gh.verdict !== "ok") {
    process.stderr.write(`ccgh checks: ${gh.text}\n`);
    return 3;
  }

  return waitForChecks({
    look: () => observe({ run: shellRun, cwd, number: parsed.number }),
    clock: realClock,
    timeout: parsed.minutes * minute,
    interval: 15_000,
    write: (text) => process.stdout.write(text),
  });
};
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
`ccgh checks <number>` waits for the checks of a pull request's head commit and reads nothing
else: it exits 0 when every check that ran passed, 1 when one failed, 2 when its time limit
(`--timeout`, 20 minutes by default) is reached first, and 3 when it cannot answer. It never
counts as a failure a run the bridge's own commit caused and GitHub never started, and it
refuses to call green a head commit the bridge pushed, since the checks that matter did not run
on it. `/ccgh:validate-iteration` merges only on 0.
```

- [ ] **Run the tests to verify they pass**

```bash
bun test src/commands/checks.test.ts
bun run verify
bun bin/ccgh checks <the number of a merged pull request>
```

Expected: PASS, 8 tests in `src/commands/checks.test.ts`, then `verify` exits 0. The last
command reaches GitHub, prints `pull request #<number> is closed: nothing to wait for` and exits 3.

- [ ] **Commit**

```bash
git add src/commands/checks.ts src/commands/checks.test.ts src/commands/doctor.ts bin/ccgh README.md
git commit -m "Wait for a pull request's checks with ccgh checks"
```
