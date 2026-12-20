---
title: Judge the checks
order: 1
issue: 190
github:
  state: closed
  pr: 194
  merged_at: 2026-12-20T11:32:31Z
  synced_at: 2026-12-20T12:09:46.699Z
---

# Judge the checks

Whether a pull request may be merged is decided by one pure function, `verdictOf`, that takes
what GitHub says about the head commit and answers `closed`, `bridge-head`, `failed`, `pending`
or `passed`, with the lines of a report. Pure, so that every rule of the specification is pinned
by a test on recorded answers, without the network: the bridge's own head commit of #187, whose
three workflows ended `failure` with no job and which `gh pr checks` showed green; the checks of
the validation pull request #162; nothing registered yet; the runs of the branch's push green
before any run of the pull request is registered; a workflow still running between two jobs
while all its check runs are finished; a failure while another check runs; a
workflow that waits for approval or that GitHub could not start; the older status API; a page cut
at 100. Reading GitHub is task 2, waiting is task 3.

**Files**

- Create: `src/checks.ts`
- Test: `src/checks.test.ts`

**Interfaces**

- Consumes: nothing.
- Produces, in `src/checks.ts`:
  - `type Pull = { number: number; state: string; sha: string }`
  - `type CheckRun = { name: string; status: string; conclusion: string | null; url: string; suite: number }`
  - `type WorkflowRun = { name: string; status: string; conclusion: string | null; url: string; actor: string | null; suite: number; event: string }`
  - `type CommitStatus = { context: string; state: string; url: string | null }`
  - `type Observation = { pull: Pull; author: string | null; checkRuns: CheckRun[]; workflowRuns: WorkflowRun[]; statuses: CommitStatus[]; truncated: boolean }`
  - `type Verdict = { outcome: "closed" | "bridge-head" | "failed" | "pending" | "passed"; lines: string[] }`
  - `const bridgeLogin = "github-actions[bot]"`
  - `const verdictOf: (observation: Observation) => Verdict`

- [ ] **Write the failing test**

`src/checks.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { type CheckRun, type Observation, verdictOf, type WorkflowRun } from "./checks";

const sha = "07ee506aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const check = ({
  name,
  conclusion,
  suite,
  status = "completed",
}: {
  name: string;
  conclusion: string | null;
  suite: number;
  status?: string;
}): CheckRun => ({
  name,
  status,
  conclusion,
  url: `https://github.com/o/r/runs/${name}`,
  suite,
});

const workflow = ({
  name,
  conclusion,
  suite,
  actor = "tropi83",
  status = "completed",
  event = "pull_request",
}: {
  name: string;
  conclusion: string | null;
  suite: number;
  actor?: string;
  status?: string;
  event?: string;
}): WorkflowRun => ({
  name,
  status,
  conclusion,
  url: `https://github.com/o/r/actions/${name}`,
  actor,
  suite,
  event,
});

const observation = (parts: Partial<Observation>): Observation => ({
  pull: { number: 187, state: "open", sha },
  author: "tropi83",
  checkRuns: [],
  workflowRuns: [],
  statuses: [],
  truncated: false,
  ...parts,
});

// Recorded on 2026-12-20: the bridge's mirror commit at the head of #187. The events were not
// recorded: each run has the default of `workflow`, pull_request.
const mirrorOf187 = {
  checkRuns: [check({ name: "sync", conclusion: "success", suite: 4 })],
  workflowRuns: [
    workflow({ name: "ccgh-sync", conclusion: "success", suite: 4 }),
    workflow({ name: "ccgh-fixes", conclusion: "failure", suite: 1, actor: "github-actions[bot]" }),
    workflow({
      name: "ccgh-action",
      conclusion: "failure",
      suite: 2,
      actor: "github-actions[bot]",
    }),
    workflow({
      name: "ccgh-validate",
      conclusion: "failure",
      suite: 3,
      actor: "github-actions[bot]",
    }),
  ],
};

describe("verdictOf", () => {
  it("never calls green a head commit the bridge pushed", () => {
    const verdict = verdictOf(observation({ author: "github-actions[bot]", ...mirrorOf187 }));

    expect(verdict.outcome).toBe("bridge-head");
    expect(verdict.lines[0]).toContain("07ee506 was pushed by the bridge");
  });

  it("counts the bridge's runs that never started as nothing, not as failures", () => {
    const verdict = verdictOf(observation(mirrorOf187));

    expect(verdict.outcome).toBe("passed");
    expect(verdict.lines).toContain(
      "not started  ccgh-validate: failure, started by the bridge with no job",
    );
  });

  // Recorded on 2026-12-20: the checks of the validation pull request #162.
  it("passes a validation pull request whose checks passed or were skipped", () => {
    const names = ["fixes", "by-reference", "push", "sync", "validate"];
    const verdict = verdictOf(
      observation({
        checkRuns: names.map((name, index) =>
          check({ name, conclusion: name === "fixes" ? "skipped" : "success", suite: index }),
        ),
        workflowRuns: names.map((name, index) =>
          workflow({
            name: `ccgh-${name}`,
            conclusion: "success",
            suite: index,
            event: name === "push" ? "push" : "pull_request",
          }),
        ),
      }),
    );

    expect(verdict.outcome).toBe("passed");
    expect(verdict.lines).toContain("passed  fixes: skipped");
  });

  it("waits while nothing is registered on the head commit", () => {
    expect(verdictOf(observation({}))).toEqual({
      outcome: "pending",
      lines: ["waiting  no check registered on 07ee506 yet"],
    });
  });

  // The branch is pushed before its pull request is opened, so the runs of the push can all be
  // green before GitHub has registered a single run of the pull request.
  it("waits while no workflow has run for the pull request itself", () => {
    const verdict = verdictOf(
      observation({
        checkRuns: [check({ name: "push", conclusion: "success", suite: 1 })],
        workflowRuns: [
          workflow({ name: "ccgh-push", conclusion: "success", suite: 1, event: "push" }),
          workflow({
            name: "ccgh-validate",
            conclusion: "failure",
            suite: 2,
            actor: "github-actions[bot]",
          }),
        ],
      }),
    );

    expect(verdict).toEqual({
      outcome: "pending",
      lines: [
        "waiting  no workflow has run for the pull request on 07ee506 yet",
        "not started  ccgh-validate: failure, started by the bridge with no job",
      ],
    });
  });

  it("waits while a check runs, and names it", () => {
    const verdict = verdictOf(
      observation({
        checkRuns: [
          check({ name: "validate", conclusion: null, suite: 1, status: "in_progress" }),
          check({ name: "push", conclusion: "success", suite: 2 }),
        ],
        workflowRuns: [
          workflow({ name: "ccgh-validate", conclusion: null, suite: 1, status: "in_progress" }),
        ],
      }),
    );

    expect(verdict).toEqual({ outcome: "pending", lines: ["waiting  validate: in_progress"] });
  });

  // A job that needs another gets its check run only once it is queued, so between the two the
  // workflow runs while every check run it has is finished.
  it("waits while a workflow still runs, even when all its check runs are finished", () => {
    const verdict = verdictOf(
      observation({
        checkRuns: [
          check({ name: "validate", conclusion: "success", suite: 1 }),
          check({ name: "lint", conclusion: "success", suite: 5 }),
        ],
        workflowRuns: [
          workflow({ name: "ccgh-validate", conclusion: "success", suite: 1 }),
          workflow({ name: "ci", conclusion: null, suite: 5, status: "in_progress" }),
        ],
      }),
    );

    expect(verdict).toEqual({ outcome: "pending", lines: ["waiting  ci: in_progress"] });
  });

  it("fails as soon as one check fails, even while another still runs", () => {
    const verdict = verdictOf(
      observation({
        checkRuns: [
          check({ name: "validate", conclusion: "failure", suite: 1 }),
          check({ name: "action", conclusion: null, suite: 2, status: "queued" }),
        ],
      }),
    );

    expect(verdict.outcome).toBe("failed");
    expect(verdict.lines).toEqual([
      "failed  validate: failure https://github.com/o/r/runs/validate",
    ]);
  });

  it("fails on a cancelled or timed out check", () => {
    for (const conclusion of [
      "cancelled",
      "timed_out",
      "action_required",
      "startup_failure",
      "stale",
    ]) {
      expect(
        verdictOf(observation({ checkRuns: [check({ name: "validate", conclusion, suite: 1 })] }))
          .outcome,
      ).toBe("failed");
    }
  });

  it("fails on a workflow a person's commit started that ran no job", () => {
    const verdict = verdictOf(
      observation({
        workflowRuns: [
          workflow({ name: "ccgh-validate", conclusion: "startup_failure", suite: 9 }),
        ],
      }),
    );

    expect(verdict.outcome).toBe("failed");
    expect(verdict.lines[0]).toStartWith("failed  ccgh-validate: startup_failure, no job ran");
  });

  it("waits for a workflow a person's commit started that waits for approval", () => {
    const verdict = verdictOf(
      observation({
        workflowRuns: [
          workflow({ name: "ccgh-validate", conclusion: "action_required", suite: 9 }),
        ],
      }),
    );

    expect(verdict.outcome).toBe("pending");
    expect(verdict.lines[0]).toStartWith("waiting  ccgh-validate: waits for someone to approve it");
  });

  it("reads the older status API too", () => {
    const failing = { context: "ci/external", state: "error", url: "https://ci.example/1" };
    const pending = { context: "ci/external", state: "pending", url: null };

    expect(verdictOf(observation({ statuses: [failing] })).outcome).toBe("failed");
    expect(verdictOf(observation({ statuses: [pending] })).outcome).toBe("pending");
  });

  it("waits rather than judge on a page cut at 100", () => {
    const verdict = verdictOf(
      observation({
        checkRuns: [check({ name: "validate", conclusion: "success", suite: 1 })],
        truncated: true,
      }),
    );

    expect(verdict.outcome).toBe("pending");
  });

  it("has nothing to wait for on a closed pull request", () => {
    const verdict = verdictOf(observation({ pull: { number: 187, state: "closed", sha } }));

    expect(verdict).toEqual({
      outcome: "closed",
      lines: ["pull request #187 is closed: nothing to wait for"],
    });
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test src/checks.test.ts
```

Expected: FAIL, `src/checks.ts` does not exist.

- [ ] **Write the implementation**

`src/checks.ts`:

```ts
export type Pull = { number: number; state: string; sha: string };
export type CheckRun = {
  name: string;
  status: string;
  conclusion: string | null;
  url: string;
  suite: number;
};
export type WorkflowRun = {
  name: string;
  status: string;
  conclusion: string | null;
  url: string;
  actor: string | null;
  suite: number;
  event: string;
};
export type CommitStatus = { context: string; state: string; url: string | null };
export type Observation = {
  pull: Pull;
  author: string | null;
  checkRuns: CheckRun[];
  workflowRuns: WorkflowRun[];
  statuses: CommitStatus[];
  truncated: boolean;
};
export type Verdict = {
  outcome: "closed" | "bridge-head" | "failed" | "pending" | "passed";
  lines: string[];
};

// The login GitHub gives the commits and runs a workflow's GITHUB_TOKEN makes, which is how the
// bridge writes.
export const bridgeLogin = "github-actions[bot]";

const passes = (conclusion: string | null): boolean =>
  ["success", "skipped", "neutral"].includes(conclusion ?? "");

export const verdictOf = ({
  pull,
  author,
  checkRuns,
  workflowRuns,
  statuses,
  truncated,
}: Observation): Verdict => {
  const short = pull.sha.slice(0, 7);

  if (pull.state !== "open") {
    return {
      outcome: "closed",
      lines: [`pull request #${pull.number} is ${pull.state}: nothing to wait for`],
    };
  }

  if (author === bridgeLogin) {
    return {
      outcome: "bridge-head",
      lines: [`${short} was pushed by the bridge, so the checks that matter did not run on it`],
    };
  }

  // A workflow run whose suite holds no check run never ran a job. Started by the bridge, it is
  // GitHub refusing to run what GITHUB_TOKEN pushed; started by a person, it either waits for
  // approval or is a workflow GitHub could not start, which gh pr checks would not show.
  const suitesWithJobs = new Set(checkRuns.map(({ suite }) => suite));
  const jobless = workflowRuns.filter(({ suite }) => !suitesWithJobs.has(suite));
  const finishedJobless = jobless.filter(({ status }) => status === "completed");
  const notStarted = finishedJobless.filter(({ actor }) => actor === bridgeLogin);
  const byPeople = finishedJobless.filter(({ actor }) => actor !== bridgeLogin);
  const awaitingApproval = byPeople.filter(({ conclusion }) => conclusion === "action_required");
  const unstartable = byPeople.filter(
    ({ conclusion }) => conclusion !== "action_required" && !passes(conclusion),
  );
  const notStartedLines = notStarted.map(
    ({ name, conclusion }) =>
      `not started  ${name}: ${conclusion}, started by the bridge with no job`,
  );

  const failures = [
    ...checkRuns
      .filter(({ status, conclusion }) => status === "completed" && !passes(conclusion))
      .map(({ name, conclusion, url }) => `failed  ${name}: ${conclusion} ${url}`),
    ...statuses
      .filter(({ state }) => state === "failure" || state === "error")
      .map(({ context, state, url }) => `failed  ${context}: ${state}${url ? ` ${url}` : ""}`),
    ...unstartable.map(
      ({ name, conclusion, url }) => `failed  ${name}: ${conclusion}, no job ran ${url}`,
    ),
  ];

  if (failures.length > 0) return { outcome: "failed", lines: [...failures, ...notStartedLines] };

  const unfinishedChecks = checkRuns.filter(({ status }) => status !== "completed");
  const suitesStillChecking = new Set(unfinishedChecks.map(({ suite }) => suite));

  const waiting = [
    ...(truncated ? ["waiting  more than 100 checks: only the first page was read"] : []),
    ...unfinishedChecks.map(({ name, status }) => `waiting  ${name}: ${status}`),
    ...statuses
      .filter(({ state }) => state === "pending")
      .map(({ context }) => `waiting  ${context}: pending`),
    // A job that needs another gets its check run only once it is queued, so a workflow can run
    // while every check run it has is finished. One whose check run is listed above is not
    // named twice.
    ...workflowRuns
      .filter(({ status, suite }) => status !== "completed" && !suitesStillChecking.has(suite))
      .map(({ name, status }) => `waiting  ${name}: ${status}`),
    ...awaitingApproval.map(
      ({ name, url }) => `waiting  ${name}: waits for someone to approve it ${url}`,
    ),
  ];

  if (waiting.length > 0) return { outcome: "pending", lines: [...waiting, ...notStartedLines] };

  if (checkRuns.length + statuses.length + workflowRuns.length === notStarted.length) {
    return {
      outcome: "pending",
      lines: [`waiting  no check registered on ${short} yet`, ...notStartedLines],
    };
  }

  // The branch is pushed before its pull request is opened, so the runs of the push can all be
  // green before GitHub has registered a single run of the pull request.
  const ranForThePull = workflowRuns.some(
    (workflow) => workflow.event === "pull_request" && !notStarted.includes(workflow),
  );

  if (!ranForThePull) {
    return {
      outcome: "pending",
      lines: [
        `waiting  no workflow has run for the pull request on ${short} yet`,
        ...notStartedLines,
      ],
    };
  }

  return {
    outcome: "passed",
    lines: [
      ...checkRuns.map(({ name, conclusion }) => `passed  ${name}: ${conclusion}`),
      ...statuses.map(({ context, state }) => `passed  ${context}: ${state}`),
      ...notStartedLines,
    ],
  };
};
```

- [ ] **Run the tests to verify they pass**

```bash
bun test src/checks.test.ts
bun run verify
```

Expected: PASS, 14 tests in `src/checks.test.ts`.

- [ ] **Commit**

```bash
git add src/checks.ts src/checks.test.ts
git commit -m "Judge a pull request's checks from what GitHub says"
```
