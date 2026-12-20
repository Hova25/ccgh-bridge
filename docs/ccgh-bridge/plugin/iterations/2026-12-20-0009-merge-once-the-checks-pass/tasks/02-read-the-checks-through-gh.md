---
title: Read the checks through gh
order: 2
issue: 191
github:
  state: closed
  pr: 195
  merged_at: 2026-12-20T11:48:23Z
  synced_at: 2026-12-20T12:09:46.702Z
---

# Read the checks through gh

`observe` asks GitHub, through `gh api`, what `verdictOf` needs about a pull request's head
commit: the pull request's state and head, the commit's author, its check runs, the workflow runs
started on it, and the statuses of the older API. It is the only code that reaches GitHub, so the
security rules live here and are tested here: the pull request number is digits and nothing else
before any request, the head is a 40-character sha before it goes into a path, `gh` is started
without a shell, and the repository is the one `gh` resolves through its `{owner}/{repo}`
placeholders, so ccgh builds no repository name. A closed pull request costs one request. Tested
with a recorded `Run`, without the network.

**Files**

- Modify: `src/checks.ts`
- Test: `src/checks.test.ts`

**Interfaces**

- Consumes: from task 1, `Observation` in `src/checks.ts`; from `src/default-branch.ts`, the
  existing `type Run = (input: { command: string; args: string[]; cwd: string }) => string`.
- Produces, in `src/checks.ts`:
  - `const isPullNumber: (text: string) => boolean`
  - `const observe: (input: { run: Run; cwd: string; number: string }) => Observation`, which
    throws an `Error` on a number that is not one, on a head that is not a sha, and whatever
    `run` throws when a request fails.

- [ ] **Write the failing test**

In `src/checks.test.ts`, the imports become:

```ts
import { describe, expect, it } from "bun:test";
import { type CheckRun, type Observation, observe, verdictOf, type WorkflowRun } from "./checks";
import type { Run } from "./default-branch";
```

and this goes at the end of the file:

```ts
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
```

- [ ] **Run it to verify it fails**

```bash
bun test src/checks.test.ts
```

Expected: FAIL, `observe` is not exported by `./checks`.

- [ ] **Write the implementation**

In `src/checks.ts`, add the import at the top:

```ts
import type { Run } from "./default-branch";
```

and this at the end of the file:

```ts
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
```

- [ ] **Run the tests to verify they pass**

```bash
bun test src/checks.test.ts
bun run verify
```

Expected: PASS, 19 tests in `src/checks.test.ts`.

- [ ] **Commit**

```bash
git add src/checks.ts src/checks.test.ts
git commit -m "Read a pull request's checks through gh api"
```
