---
title: Say exactly how to let Actions open pull requests
order: 3
issue: 230
github:
  state: closed
  pr: 237
  merged_at: 2026-12-21T15:01:14Z
  synced_at: 2026-12-21T15:14:48.159Z
---

# Say exactly how to let Actions open pull requests

The bridge writes with `GITHUB_TOKEN`, and keeps it. To open the `bot/ship/<reference>` pull
request that marks an iteration shipped, the repository must allow "Allow GitHub Actions to
create and approve pull requests"; here it does not, and four of those pull requests were opened
by hand. `ccgh doctor` already reports the setting, but GitHub answers it only to admins, so
nearly everyone reads `?` and a page name. This task makes the finding say exactly what to do,
for anyone: where to click, who can, and what an organization owner does first when the box
cannot be ticked. It also gives the README one section on what someone does by hand: that
setting, the approval of the runs the bridge's commits start, and the ruleset requiring
`validate`.

What GitHub says was read on 2026-12-21: the `GITHUB_TOKEN` page
(https://docs.github.com/en/actions/concepts/security/github_token, undated), the page on
approving workflow runs
(https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks), and
the changelog entry of 2026-06-11, "Bot-created pull requests can run workflows if approved".
Measured the same day: `GET repos/{owner}/{repo}/actions/permissions/workflow` answers 403 to a
collaborator with push rights who is not an admin, and `GET
orgs/{org}/actions/permissions/workflow` needs an organization admin. Whether an organization
that refuses the setting stops a repository admin from allowing it is not documented, so the
finding gives both paths and never asserts which wins.

The finding reads, each with `gh api` and `--jq`, never a write: the repository's answer; when it
is not `true`, the owner's type from `repos/<repository>`; and when the owner is an
`Organization`, the organization's answer. A repository that allows it costs one read, as today.

| Answers | Verdict | Text |
| ------- | ------- | ---- |
| repository `true` | `ok` | `Actions may open pull requests` |
| organization `false` | `fix` | `the organization <owner> does not let Actions open pull requests, which the bridge does to ship an iteration; an owner of <owner> ticks "Allow GitHub Actions to create and approve pull requests" in its Settings > Actions > General > Workflow permissions, then a repository admin ticks it in the repository's` |
| repository `false` | `fix` | `Actions may not open pull requests, which the bridge does to ship an iteration; a repository admin ticks "Allow GitHub Actions to create and approve pull requests" in Settings > Actions > General > Workflow permissions` |
| repository unreadable | `?` | `Actions may open pull requests: only an admin can read it; a repository admin checks that "Allow GitHub Actions to create and approve pull requests" is ticked in Settings > Actions > General > Workflow permissions` |

In an organization whose own answer is not `true`, the last two end with `; if it cannot be
ticked, an owner of <owner> ticks it first in the organization's Settings > Actions > General >
Workflow permissions`. Exit codes follow the verdicts as before; the one change is an
organization's repository that a non-admin cannot read, whose organization answers `false`: it
was `?`, exit 0, and is now `fix`, exit 1.

**Files**

- Modify: `src/commands/doctor.ts` (`pullRequestFinding`, and a new `organizationOf`)
- Modify: `src/commands/doctor.test.ts`
- Modify: `README.md` (a new section, *What someone does by hand*, and two sentences of the
  doctor's paragraphs)
- Test: `src/commands/doctor.test.ts`

**Interfaces**

- Consumes: nothing from tasks 1 and 2, which touch no TypeScript under `src/commands/doctor.ts`.
- Produces: `pullRequestFinding({ run, cwd, repository }): Finding`, same signature and position
  in `diagnose` as today (index 4), with the texts above.

- [ ] **Write the failing test**

In `src/commands/doctor.test.ts`, next to `permission`, two more commands the world answers:

```ts
const ownerType = "gh api repos/o/r --jq .owner.type";
const organizationPermission =
  "gh api orgs/o/actions/permissions/workflow --jq .can_approve_pull_request_reviews";
```

and in `healthy`, after `[permission]: "true",`:

```ts
    [ownerType]: "User",
    [organizationPermission]: "true",
```

The test "only reads" accepts organization reads too; it still refuses anything that is not a
`gh api` read with `--jq`:

```ts
const reads = /^gh (--version|auth status|api (repos|orgs)\/\S+ --jq \S+|repo view)/;
```

declared beside `permission`, and the test runs over a world where the organization is read too:

```ts
  it("only reads: it never asks gh or git to change anything", () => {
    const organization = { [permission]: new Error("HTTP 403"), [ownerType]: "Organization" };

    for (const run of [world(), world(organization)]) {
      diagnose({ cwd: root, gitHook: active, run });

      for (const line of run.asked) {
        expect(line, line).toMatch(reads);
        expect(line, line).not.toMatch(/-X|--method|-f |--field/);
      }
    }
  });
```
Replace the two tests "cannot tell the pull request setting without admin rights, and says
where it is" and "asks for the setting when it is off" with:

```ts
  const setting = '"Allow GitHub Actions to create and approve pull requests"';
  const page = "Settings > Actions > General > Workflow permissions";

  it("asks nothing more when Actions may open pull requests", () => {
    const run = world();
    const findings = diagnose({ cwd: root, gitHook: active, run });

    expect(findings[4]).toEqual({ verdict: "ok", text: "Actions may open pull requests" });
    expect(run.asked).not.toContain(ownerType);
  });

  it("tells a non-admin exactly where the setting is and who can tick it", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ [permission]: new Error("HTTP 403") }),
    });

    expect(findings[4]).toEqual({
      verdict: "?",
      text: `Actions may open pull requests: only an admin can read it; a repository admin checks that ${setting} is ticked in ${page}`,
    });
  });

  it("asks a repository admin to tick it when it is off", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ [permission]: "false" }),
    });

    expect(findings[4]).toEqual({
      verdict: "fix",
      text: `Actions may not open pull requests, which the bridge does to ship an iteration; a repository admin ticks ${setting} in ${page}`,
    });
  });

  it("names the organization when it is the one that says no", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({
        [permission]: new Error("HTTP 403"),
        [ownerType]: "Organization",
        [organizationPermission]: "false",
      }),
    });

    expect(findings[4]).toEqual({
      verdict: "fix",
      text: `the organization o does not let Actions open pull requests, which the bridge does to ship an iteration; an owner of o ticks ${setting} in its ${page}, then a repository admin ticks it in the repository's`,
    });
  });

  it("gives both paths in an organization it cannot read, without saying which wins", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({
        [permission]: new Error("HTTP 403"),
        [ownerType]: "Organization",
        [organizationPermission]: new Error("HTTP 403"),
      }),
    });

    expect(findings[4]).toEqual({
      verdict: "?",
      text: `Actions may open pull requests: only an admin can read it; a repository admin checks that ${setting} is ticked in ${page}; if it cannot be ticked, an owner of o ticks it first in the organization's ${page}`,
    });
  });

  it("leaves the organization out when it allows the setting", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ [permission]: "false", [ownerType]: "Organization" }),
    });

    expect(findings[4]?.verdict).toBe("fix");
    expect(findings[4]?.text).not.toContain("organization");
  });
```

- [ ] **Run it to verify it fails**

```bash
bun test src/commands/doctor.test.ts
```

Expected: the four tests that compare whole texts fail on the old wording ("cannot tell without
admin rights; see …", "at the end of an iteration; allow it in …"). "asks nothing more",
"leaves the organization out" and "only reads" pass already: the old code never reads the
organization, and its texts never name one.

- [ ] **Write the implementation**

In `src/commands/doctor.ts`, beside `settingsPage`:

```ts
const setting = '"Allow GitHub Actions to create and approve pull requests"';
```

and in place of `pullRequestFinding`:

```ts
const organizationOf = ({
  run,
  cwd,
  repository,
}: {
  run: Run;
  cwd: string;
  repository: string;
}): { owner: string; allows: string | null } | null => {
  const type = ask({ run, cwd, args: ["api", `repos/${repository}`, "--jq", ".owner.type"] });

  if (type !== "Organization") return null;

  const [owner = ""] = repository.split("/");
  const allows = ask({
    run,
    cwd,
    args: [
      "api",
      `orgs/${owner}/actions/permissions/workflow`,
      "--jq",
      ".can_approve_pull_request_reviews",
    ],
  });

  return { owner, allows };
};

const pullRequestFinding = ({
  run,
  cwd,
  repository,
}: {
  run: Run;
  cwd: string;
  repository: string;
}): Finding => {
  const allowed = ask({
    run,
    cwd,
    args: [
      "api",
      `repos/${repository}/actions/permissions/workflow`,
      "--jq",
      ".can_approve_pull_request_reviews",
    ],
  });

  if (allowed === "true") return { verdict: "ok", text: "Actions may open pull requests" };

  const why = "which the bridge does to ship an iteration";
  const organization = organizationOf({ run, cwd, repository });

  if (organization?.allows === "false") {
    return {
      verdict: "fix",
      text: `the organization ${organization.owner} does not let Actions open pull requests, ${why}; an owner of ${organization.owner} ticks ${setting} in its ${settingsPage}, then a repository admin ticks it in the repository's`,
    };
  }

  // GitHub does not document whether an organization's refusal binds its repositories, so
  // both paths are given rather than one asserted.
  const first =
    organization && organization.allows !== "true"
      ? `; if it cannot be ticked, an owner of ${organization.owner} ticks it first in the organization's ${settingsPage}`
      : "";

  if (allowed === "false") {
    return {
      verdict: "fix",
      text: `Actions may not open pull requests, ${why}; a repository admin ticks ${setting} in ${settingsPage}${first}`,
    };
  }

  // The API answers only to admins, so most people running this land here.
  return {
    verdict: "?",
    text: `Actions may open pull requests: only an admin can read it; a repository admin checks that ${setting} is ticked in ${settingsPage}${first}`,
  };
};
```

`<repository>` is already validated by `isRepository` before `pullRequestFinding` is called, so
`owner` is a plain path segment.

In `README.md`, in the paragraph on the runs of the bridge's commits, replace

```markdown
from the Actions tab. The generated workflows do not yet pass another token to the action.
```

with

```markdown
from the Actions tab. *What someone does by hand* says how.
```

and at the end of the paragraph on what a bridge commit does not trigger, replace

```markdown
open a pull request unless the repository lets Actions do so, which is why the
`bot/ship/<reference>` pull request that marks an iteration shipped may have to be opened by
hand.
```

with

```markdown
open a pull request unless the repository lets Actions do so; without that, the
`bot/ship/<reference>` pull request that marks an iteration shipped is opened by hand.
```

Then add this section between *What checks what* and *Requirements*:

```markdown
## What someone does by hand

Three things are done by hand on GitHub: two settings an admin changes once, and an approval
anyone with write access gives each time; `ccgh doctor` reports the settings and notes the
approval. What GitHub says about them was read on 2026-12-21: the
[`GITHUB_TOKEN` page](https://docs.github.com/en/actions/concepts/security/github_token), the
page on [approving workflow runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks),
and the changelog entry of 2026-06-11,
[Bot-created pull requests can run workflows if approved](https://blog.github.com/changelog/2026-06-11-bot-created-pull-requests-can-run-workflows-if-approved/).

**Let Actions open pull requests.** The bridge writes with `GITHUB_TOKEN`, the token every
workflow already has, and keeps no secret of its own. To open the `bot/ship/<reference>` pull
request that marks an iteration shipped, a repository admin ticks "Allow GitHub Actions to create
and approve pull requests" in Settings > Actions > General > Workflow permissions. A repository
in a personal account starts with it off; one in an organization inherits the organization's
choice, and when the box cannot be ticked, an owner of the organization ticks it first in the
organization's Settings > Actions > General > Workflow permissions. The same box lets any
workflow of the repository approve a pull request, which counts where reviews are required.
Without it, the ship pull request is opened by hand.

**Approve the runs of the bridge's commits.** A push made with `GITHUB_TOKEN` starts no workflow
run of its own. When the bridge commits to a branch whose pull request is open, such as a fix's,
GitHub creates that pull request's runs in an approval-required state: the pull request shows
"Awaiting approval", and anyone with write access clicks "Approve workflows to run" in it, or
opens the waiting run from the Actions tab and approves it there. Until then `validate` stays
pending on that commit; left unapproved, the runs end as failures with no job when the pull
request closes. Only another token, a GitHub App's or a person's, would end the approvals, and
ccgh asks for neither.

**Require `validate`.** A ruleset on the base branch that requires `validate` from GitHub
Actions is what stops a pull request from merging before its checks pass; `ccgh doctor` warns
while there is none. While the bridge commits with `GITHUB_TOKEN`, it is also why the approval
above comes before a merge.
```

- [ ] **Run the tests to verify they pass**

```bash
bun test src/commands/doctor.test.ts
bun run verify
bun bin/ccgh doctor
```

Expected: all tests pass. Run by a collaborator who is not an admin of this repository, which a
user account owns, the pull request line of `ccgh doctor` reads `?` followed by the
repository-admin text, without the organization part.

- [ ] **Commit**

```bash
git add src/commands/doctor.ts src/commands/doctor.test.ts README.md
git commit -m "Say exactly how to let Actions open pull requests"
```
