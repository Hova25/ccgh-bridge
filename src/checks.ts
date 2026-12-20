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
