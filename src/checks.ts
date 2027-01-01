import type { Run } from "./default-branch";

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

const approvalLine = ({ name, url }: WorkflowRun): string =>
  `waiting  ${name}: waits for someone to approve it ${url}`;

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

  // The branch is pushed before its pull request is opened, so the runs of the push can all be
  // green before GitHub has registered a single run of the pull request.
  const ranForThePull = workflowRuns.some(
    (workflow) => workflow.event === "pull_request" && !notStarted.includes(workflow),
  );

  // GitHub runs nothing on what GITHUB_TOKEN pushed until someone approves it, so on the bridge's own
  // commit a run that never started is a check that is missing, and not one to leave aside.
  if (author === bridgeLogin) {
    const pushed = `${short} was pushed by the bridge`;
    const unapproved = finishedJobless.filter(({ conclusion }) => conclusion === "action_required");
    const lines =
      unapproved.length > 0
        ? [
            `${pushed}, and these checks wait for someone to approve them; once they are approved, run ccgh checks ${pull.number} again`,
            ...unapproved.map(approvalLine),
          ]
        : notStarted.length > 0
          ? [`${pushed}, and these checks did not run on it`, ...notStartedLines]
          : ranForThePull
            ? null
            : [`${pushed}, and no check of the pull request ran on it`];

    if (lines) return { outcome: "bridge-head", lines };
  }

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
    ...awaitingApproval.map(approvalLine),
  ];

  if (waiting.length > 0) return { outcome: "pending", lines: [...waiting, ...notStartedLines] };

  if (checkRuns.length + statuses.length + workflowRuns.length === notStarted.length) {
    return {
      outcome: "pending",
      lines: [`waiting  no check registered on ${short} yet`, ...notStartedLines],
    };
  }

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

type PullAnswer = { state?: string; head?: { sha?: unknown } };
type CommitAnswer = { author?: { login?: string } | null };
type CheckRunsAnswer = {
  total_count?: number;
  check_runs?: {
    name: string;
    status: string;
    conclusion: string | null;
    html_url: string;
    check_suite?: { id: number } | null;
  }[];
};
type WorkflowRunsAnswer = {
  total_count?: number;
  workflow_runs?: {
    name: string;
    status: string;
    conclusion: string | null;
    html_url: string;
    triggering_actor?: { login?: string } | null;
    check_suite_id: number;
    event: string;
  }[];
};
type StatusAnswer = {
  total_count?: number;
  statuses?: { context: string; state: string; target_url: string | null }[];
};

export const isPullNumber = (text: string): boolean => /^[1-9][0-9]*$/.test(text);

const isSha = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{40}$/.test(value);

// gh fills {owner} and {repo} from the working directory's remote, so no repository name is
// built here; the number and the sha are checked before they are put in a path.
const api = <Answer>({ run, cwd, path }: { run: Run; cwd: string; path: string }): Answer =>
  JSON.parse(run({ command: "gh", args: ["api", path], cwd })) as Answer;

export const observe = ({
  run,
  cwd,
  number,
}: {
  run: Run;
  cwd: string;
  number: string;
}): Observation => {
  if (!isPullNumber(number)) throw new Error(`not a pull request number: ${number}`);

  const repository = "repos/{owner}/{repo}";
  const pull = api<PullAnswer>({ run, cwd, path: `${repository}/pulls/${number}` });
  const sha = pull.head?.sha;

  if (!isSha(sha)) throw new Error(`GitHub gave no head commit for pull request #${number}`);

  const state = pull.state ?? "unknown";
  const nothing = { author: null, checkRuns: [], workflowRuns: [], statuses: [], truncated: false };

  if (state !== "open") return { pull: { number: Number(number), state, sha }, ...nothing };

  const commit = api<CommitAnswer>({ run, cwd, path: `${repository}/commits/${sha}` });
  const checks = api<CheckRunsAnswer>({
    run,
    cwd,
    path: `${repository}/commits/${sha}/check-runs?per_page=100`,
  });
  const runs = api<WorkflowRunsAnswer>({
    run,
    cwd,
    path: `${repository}/actions/runs?head_sha=${sha}&per_page=100`,
  });
  const status = api<StatusAnswer>({
    run,
    cwd,
    path: `${repository}/commits/${sha}/status?per_page=100`,
  });

  const checkRuns = (checks.check_runs ?? []).map((check) => ({
    name: check.name,
    status: check.status,
    conclusion: check.conclusion,
    url: check.html_url,
    suite: check.check_suite?.id ?? 0,
  }));
  const workflowRuns = (runs.workflow_runs ?? []).map((workflow) => ({
    name: workflow.name,
    status: workflow.status,
    conclusion: workflow.conclusion,
    url: workflow.html_url,
    actor: workflow.triggering_actor?.login ?? null,
    suite: workflow.check_suite_id,
    event: workflow.event,
  }));
  const statuses = (status.statuses ?? []).map(({ context, state, target_url }) => ({
    context,
    state,
    url: target_url,
  }));

  return {
    pull: { number: Number(number), state, sha },
    author: commit.author?.login ?? null,
    checkRuns,
    workflowRuns,
    statuses,
    truncated:
      (checks.total_count ?? 0) > checkRuns.length ||
      (runs.total_count ?? 0) > workflowRuns.length ||
      (status.total_count ?? 0) > statuses.length,
  };
};
