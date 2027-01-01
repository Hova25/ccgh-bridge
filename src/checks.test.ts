import { describe, expect, it } from "bun:test";
import { type CheckRun, type Observation, observe, verdictOf, type WorkflowRun } from "./checks";
import type { Run } from "./default-branch";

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

// Recorded on 2026-12-30: the same runs of the bridge's commit at the head of #408, before someone
// approved them, when none had a job, and after.
const names408 = ["ccgh-fixes", "ccgh-action", "ccgh-validate", "verify"];
const bridgeHead = { author: "github-actions[bot]" };
const awaiting408 = names408.map((name, suite) =>
  workflow({ name, conclusion: "action_required", suite, actor: "github-actions[bot]" }),
);
const approved408 = {
  checkRuns: ["fixes", "by-reference", "validate", "verify (macos-latest)"].map((name, suite) =>
    check({ name, conclusion: "success", suite }),
  ),
  workflowRuns: names408.map((name, suite) => workflow({ name, conclusion: "success", suite })),
};

describe("verdictOf", () => {
  it("refuses a head commit the bridge pushed when its checks did not run", () => {
    const verdict = verdictOf(observation({ ...bridgeHead, ...mirrorOf187 }));

    expect(verdict).toEqual({
      outcome: "bridge-head",
      lines: [
        "07ee506 was pushed by the bridge, and these checks did not run on it",
        "not started  ccgh-fixes: failure, started by the bridge with no job",
        "not started  ccgh-action: failure, started by the bridge with no job",
        "not started  ccgh-validate: failure, started by the bridge with no job",
      ],
    });
  });

  it("refuses a head commit the bridge pushed when nothing ran for the pull request", () => {
    expect(verdictOf(observation(bridgeHead))).toEqual({
      outcome: "bridge-head",
      lines: ["07ee506 was pushed by the bridge, and no check of the pull request ran on it"],
    });
  });

  it("refuses a head commit the bridge pushed while its checks wait for approval, and says so", () => {
    expect(verdictOf(observation({ ...bridgeHead, workflowRuns: awaiting408 }))).toEqual({
      outcome: "bridge-head",
      lines: [
        "07ee506 was pushed by the bridge, and these checks wait for someone to approve them; once they are approved, run ccgh checks 187 again",
        ...names408.map(
          (name) =>
            `waiting  ${name}: waits for someone to approve it https://github.com/o/r/actions/${name}`,
        ),
      ],
    });
  });

  it("still refuses it when only some of its checks were approved", () => {
    const verdict = verdictOf(
      observation({
        ...bridgeHead,
        checkRuns: approved408.checkRuns.slice(0, 3),
        workflowRuns: [...approved408.workflowRuns.slice(0, 3), ...awaiting408.slice(3)],
      }),
    );

    expect(verdict.outcome).toBe("bridge-head");
    expect(verdict.lines[1]).toContain("waiting  verify: waits for someone to approve it");
  });

  it("judges the checks that ran on a head commit the bridge pushed, once approved", () => {
    const verdict = verdictOf(observation({ ...bridgeHead, ...approved408 }));

    expect(verdict.outcome).toBe("passed");
    expect(verdict.lines).toContain("passed  validate: success");
  });

  it("fails or waits on a head commit the bridge pushed as on any other", () => {
    const [first, ...others] = approved408.checkRuns as [CheckRun, ...CheckRun[]];
    const having = (changed: Partial<CheckRun>) =>
      verdictOf(
        observation({
          ...bridgeHead,
          ...approved408,
          checkRuns: [{ ...first, ...changed }, ...others],
        }),
      ).outcome;

    expect(having({ conclusion: "failure" })).toBe("failed");
    expect(having({ conclusion: null, status: "in_progress" })).toBe("pending");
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

const recorded = (answers: Record<string, unknown>): { run: Run; calls: string[][] } => {
  const calls: string[][] = [];
  const run: Run = ({ command, args }) => {
    calls.push([command, ...args]);
    const answer = answers[args[1] ?? ""];

    if (answer === undefined) throw new Error(`unexpected request ${args.join(" ")}`);

    return JSON.stringify(answer);
  };

  return { run, calls };
};

const head = "0123456789abcdef0123456789abcdef01234567";
const paths = {
  pull: "repos/{owner}/{repo}/pulls/162",
  commit: `repos/{owner}/{repo}/commits/${head}`,
  checks: `repos/{owner}/{repo}/commits/${head}/check-runs?per_page=100`,
  runs: `repos/{owner}/{repo}/actions/runs?head_sha=${head}&per_page=100`,
  status: `repos/{owner}/{repo}/commits/${head}/status?per_page=100`,
};

describe("observe", () => {
  it("reads the head commit's check runs, workflow runs and statuses through gh api", () => {
    const { run, calls } = recorded({
      [paths.pull]: { state: "open", head: { sha: head } },
      [paths.commit]: { author: { login: "tropi83" } },
      [paths.checks]: {
        total_count: 1,
        check_runs: [
          {
            name: "validate",
            status: "completed",
            conclusion: "success",
            html_url: "u1",
            check_suite: { id: 7 },
          },
        ],
      },
      [paths.runs]: {
        total_count: 1,
        workflow_runs: [
          {
            name: "ccgh-validate",
            status: "completed",
            conclusion: "success",
            html_url: "u2",
            triggering_actor: { login: "tropi83" },
            check_suite_id: 7,
            event: "pull_request",
          },
        ],
      },
      [paths.status]: { total_count: 0, statuses: [] },
    });

    expect(observe({ run, cwd: "/repo", number: "162" })).toEqual({
      pull: { number: 162, state: "open", sha: head },
      author: "tropi83",
      checkRuns: [
        { name: "validate", status: "completed", conclusion: "success", url: "u1", suite: 7 },
      ],
      workflowRuns: [
        {
          name: "ccgh-validate",
          status: "completed",
          conclusion: "success",
          url: "u2",
          actor: "tropi83",
          suite: 7,
          event: "pull_request",
        },
      ],
      statuses: [],
      truncated: false,
    });
    expect(calls).toEqual(Object.values(paths).map((path) => ["gh", "api", path]));
  });

  it("stops after the pull request when it is not open", () => {
    const { run, calls } = recorded({ [paths.pull]: { state: "closed", head: { sha: head } } });

    expect(observe({ run, cwd: "/repo", number: "162" }).pull.state).toBe("closed");
    expect(calls).toHaveLength(1);
  });

  it("refuses a number that is not one before any request", () => {
    const { run, calls } = recorded({});

    for (const number of ["", "0", "12a", "1;rm", "-1", "007"]) {
      expect(() => observe({ run, cwd: "/repo", number })).toThrow("not a pull request number");
    }
    expect(calls).toHaveLength(0);
  });

  it("refuses a head commit that is not a sha", () => {
    const { run } = recorded({ [paths.pull]: { state: "open", head: { sha: "main; echo" } } });

    expect(() => observe({ run, cwd: "/repo", number: "162" })).toThrow("no head commit");
  });

  it("says when a page was cut", () => {
    const { run } = recorded({
      [paths.pull]: { state: "open", head: { sha: head } },
      [paths.commit]: { author: null },
      [paths.checks]: { total_count: 150, check_runs: [] },
      [paths.runs]: { total_count: 0, workflow_runs: [] },
      [paths.status]: { total_count: 0, statuses: [] },
    });
    const seen = observe({ run, cwd: "/repo", number: "162" });

    expect(seen.truncated).toBe(true);
    expect(seen.author).toBeNull();
  });
});
