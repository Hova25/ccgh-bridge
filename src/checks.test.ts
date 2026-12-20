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
