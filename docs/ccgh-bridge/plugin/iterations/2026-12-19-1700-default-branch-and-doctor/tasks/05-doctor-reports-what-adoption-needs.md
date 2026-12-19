---
title: Doctor reports what adoption needs
order: 5
issue: 154
github:
  state: closed
  pr: 159
  merged_at: "2026-12-19T19:02:49Z"
  synced_at: "2026-12-19T19:17:05.390Z"
---

# Doctor reports what adoption needs

An adopted repository depends on things nothing checks: `gh` installed and signed in, a `base`
that matches GitHub, workflows written for that base, an action `uses:` can reach, and the
setting that lets Actions open pull requests. It also meets, without warning, runs that wait for
approval because the bridge writes with `GITHUB_TOKEN`. This task adds `ccgh doctor`, a read-only
report of all of it, and has `ccgh init` print that report when it finishes, without ever
changing `init`'s exit code. It comes last because it reads the `base` and the workflows the
earlier tasks write.

**Files**

- Create: `src/commands/doctor.ts` — `diagnose`, `report` and the `ccgh doctor` command
- Create: `src/commands/doctor.test.ts`
- Modify: `src/commands/init.ts` — prints the report unless `--no-doctor`
- Modify: `src/commands/init.test.ts`
- Modify: `bin/ccgh` — registers `doctor`; `init`'s usage line gains `[--no-doctor]`
- Modify: `README.md` — what `ccgh doctor` checks, and the approval note

**Interfaces**

- Consumes: `baseBranch`, `shellRun` and `Run` from task 1; the generated
  `.github/workflows/ccgh-validate.yml` trigger `branches: [<base>]` from task 2.
- Produces:
  - `type Finding = { verdict: "ok" | "fix" | "?" | "note"; text: string }`
  - `diagnose({ cwd, run }: { cwd: string; run: Run }): Finding[]`
  - `report(findings: Finding[]): string`
  - `run({ argv, cwd, diagnose })` in `src/commands/init.ts`, where `diagnose` is an optional
    `(input: { cwd: string }) => string` returning the printed report

- [ ] **Write the failing test**

Create `src/commands/doctor.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Run } from "../default-branch";
import { diagnose, type Finding, report } from "./doctor";

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-doctor-"));
  await mkdir(join(root, ".git"));
  await mkdir(join(root, ".github", "workflows"), { recursive: true });
  await writeFile(
    join(root, "ccgh.json"),
    '{ "repository": "o/r", "action": "Hova25/ccgh-bridge@v1" }\n',
    "utf8",
  );
  await writeFile(
    join(root, ".github", "workflows", "ccgh-validate.yml"),
    "on:\n  pull_request:\n    branches: [main]\n",
    "utf8",
  );
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

// Every command answers as a healthy repository would, unless an answer overrides it. An answer
// that is an Error is thrown, the way a failing command throws.
const world =
  (overrides: Record<string, string | Error> = {}): Run =>
  ({ command, args }) => {
    const asked = [command, ...args].join(" ");
    const healthy: Record<string, string> = {
      "gh --version": "gh version 2.80.0",
      "gh auth status": "Logged in",
      "gh api repos/o/r --jq .default_branch": "main",
      "gh api repos/Hova25/ccgh-bridge --jq .visibility": "public",
      "gh api repos/Hova25/ccgh-bridge/commits/v1 --jq .sha": "abc123",
      "gh api repos/o/r/actions/permissions/workflow --jq .can_approve_pull_request_reviews":
        "true",
    };
    const answer = overrides[asked] ?? healthy[asked] ?? new Error(`unexpected: ${asked}`);

    if (answer instanceof Error) throw answer;

    return answer;
  };

const verdicts = (findings: Finding[]) => findings.map((finding) => finding.verdict);

describe("ccgh doctor", () => {
  it("finds nothing to fix in a healthy repository, and still notes the approval", () => {
    const findings = diagnose({ cwd: root, run: world() });

    expect(verdicts(findings)).toEqual(["ok", "ok", "ok", "ok", "ok", "note"]);
    expect(findings.at(-1)?.text).toContain("token");
  });

  it("says how to install gh, and cannot tell the rest without it", () => {
    const findings = diagnose({ cwd: root, run: world({ "gh --version": new Error("ENOENT") }) });

    expect(findings[0]).toEqual({
      verdict: "fix",
      text: "gh is not installed; install it from https://cli.github.com",
    });
    expect(verdicts(findings)).toEqual(["fix", "?", "ok", "?", "?", "note"]);
  });

  it("says how to sign in when gh is signed out", () => {
    const findings = diagnose({
      cwd: root,
      run: world({ "gh auth status": new Error("not logged in") }),
    });

    expect(findings[0]?.text).toContain("gh auth login");
  });

  it("reports a base that disagrees with GitHub, and says what to write", () => {
    const findings = diagnose({
      cwd: root,
      run: world({ "gh api repos/o/r --jq .default_branch": "trunk" }),
    });

    expect(findings[1]).toEqual({
      verdict: "fix",
      text: 'base: ccgh.json says main, GitHub says trunk; set "base": "trunk" and run ccgh init',
    });
  });

  it("reports workflows written for another branch than the base", async () => {
    await writeFile(
      join(root, "ccgh.json"),
      '{ "repository": "o/r", "base": "trunk", "action": "Hova25/ccgh-bridge@v1" }\n',
      "utf8",
    );

    const findings = diagnose({
      cwd: root,
      run: world({ "gh api repos/o/r --jq .default_branch": "trunk" }),
    });

    expect(findings[2]).toEqual({
      verdict: "fix",
      text: "workflows: ccgh-validate.yml triggers on main, base is trunk; run ccgh init",
    });
  });

  it("reports a private action, which uses: cannot reach from another repository", () => {
    const findings = diagnose({
      cwd: root,
      run: world({ "gh api repos/Hova25/ccgh-bridge --jq .visibility": "private" }),
    });

    expect(findings[3]?.verdict).toBe("fix");
    expect(findings[3]?.text).toContain("private");
  });

  it("accepts the repository's own action by path", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "repository": "o/r", "action": "./" }\n', "utf8");

    expect(diagnose({ cwd: root, run: world() })[3]?.verdict).toBe("ok");
  });

  it("cannot tell the pull request setting without admin rights, and says where it is", () => {
    const findings = diagnose({
      cwd: root,
      run: world({
        "gh api repos/o/r/actions/permissions/workflow --jq .can_approve_pull_request_reviews":
          new Error("HTTP 403"),
      }),
    });

    expect(findings[4]?.verdict).toBe("?");
    expect(findings[4]?.text).toContain("Settings > Actions > General");
  });

  it("asks for the setting when it is off", () => {
    const findings = diagnose({
      cwd: root,
      run: world({
        "gh api repos/o/r/actions/permissions/workflow --jq .can_approve_pull_request_reviews":
          "false",
      }),
    });

    expect(findings[4]?.verdict).toBe("fix");
  });

  it("prints one finding a line, its verdict in a column", () => {
    expect(
      report([
        { verdict: "ok", text: "a" },
        { verdict: "?", text: "b" },
      ]),
    ).toBe("ok    a\n?     b\n");
  });
});
```

In `src/commands/init.test.ts`, inside `describe("ccgh init", …)`:

```ts
  it("prints the doctor's report when it is done, and keeps its own exit code", async () => {
    let printed = "";
    const write = process.stdout.write;

    process.stdout.write = ((chunk: string) => {
      printed += chunk;
      return true;
    }) as typeof process.stdout.write;

    try {
      expect(await run({ argv: [], cwd: root, diagnose: () => "fix   something\n" })).toBe(0);
    } finally {
      process.stdout.write = write;
    }

    expect(printed).toContain("Doctor:\nfix   something\n");
  });

  it("skips the doctor when asked", async () => {
    let asked = false;

    await run({
      argv: ["--no-doctor"],
      cwd: root,
      diagnose: () => {
        asked = true;
        return "";
      },
    });

    expect(asked).toBe(false);
  });
```

Every other `run({ argv: …, cwd: … })` in `src/commands/init.test.ts` passes
`diagnose: () => ""`, so that no test asks GitHub anything.

- [ ] **Run it to verify it fails**

```bash
bun test src/commands/doctor.test.ts src/commands/init.test.ts
```

Expected: FAIL; `./doctor` does not exist and `init` prints no report.

- [ ] **Write the implementation**

Create `src/commands/doctor.ts`:

```ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { baseBranch, configuration } from "../configuration";
import { type Run, shellRun } from "../default-branch";
import { repositoryRoot } from "../project";

export type Finding = { verdict: "ok" | "fix" | "?" | "note"; text: string };

const defaultAction = "Hova25/ccgh-bridge@v1";
const settingsPage = "Settings > Actions > General > Workflow permissions";

const ask = ({ run, cwd, args }: { run: Run; cwd: string; args: string[] }): string | null => {
  try {
    return run({ command: "gh", args, cwd }).trim();
  } catch {
    return null;
  }
};

const ghFinding = ({ run, cwd }: { run: Run; cwd: string }): Finding => {
  if (ask({ run, cwd, args: ["--version"] }) === null) {
    return { verdict: "fix", text: "gh is not installed; install it from https://cli.github.com" };
  }

  if (ask({ run, cwd, args: ["auth", "status"] }) === null) {
    return { verdict: "fix", text: "gh is not signed in; run gh auth login" };
  }

  return { verdict: "ok", text: "gh is installed and signed in" };
};

const baseFinding = ({
  run,
  cwd,
  repository,
  base,
}: {
  run: Run;
  cwd: string;
  repository: string;
  base: string;
}): Finding => {
  const github = ask({ run, cwd, args: ["api", `repos/${repository}`, "--jq", ".default_branch"] });

  if (!github) return { verdict: "?", text: `base: cannot ask GitHub for ${repository}'s default branch` };

  return github === base
    ? { verdict: "ok", text: `base is ${base}, as on GitHub` }
    : {
        verdict: "fix",
        text: `base: ccgh.json says ${base}, GitHub says ${github}; set "base": "${github}" and run ccgh init`,
      };
};

const workflowFinding = ({ root, base }: { root: string; base: string }): Finding => {
  const file = join(root, ".github", "workflows", "ccgh-validate.yml");

  if (!existsSync(file)) return { verdict: "?", text: "workflows: none written yet; run ccgh init" };

  const trigger = readFileSync(file, "utf8").match(/branches: \[([^\]]+)\]/)?.[1]?.trim();

  if (!trigger) return { verdict: "?", text: "workflows: ccgh-validate.yml names no branch" };

  return trigger === base
    ? { verdict: "ok", text: `workflows trigger on ${base}` }
    : {
        verdict: "fix",
        text: `workflows: ccgh-validate.yml triggers on ${trigger}, base is ${base}; run ccgh init`,
      };
};

const actionFinding = ({
  run,
  cwd,
  repository,
  action,
}: {
  run: Run;
  cwd: string;
  repository: string;
  action: string;
}): Finding => {
  if (action.startsWith("./")) return { verdict: "ok", text: `action ${action} is this repository's own` };

  const [, owner, name, ref] = action.match(/^([^/]+)\/([^@]+)@(.+)$/) ?? [];

  if (!owner || !name || !ref) return { verdict: "fix", text: `action ${action} is not owner/repo@ref` };

  const visibility = ask({ run, cwd, args: ["api", `repos/${owner}/${name}`, "--jq", ".visibility"] });

  if (visibility === null) return { verdict: "fix", text: `action ${action}: ${owner}/${name} cannot be reached` };

  if (ask({ run, cwd, args: ["api", `repos/${owner}/${name}/commits/${ref}`, "--jq", ".sha"] }) === null) {
    return { verdict: "fix", text: `action ${action}: ${ref} does not exist in ${owner}/${name}` };
  }

  // uses: reaches a private repository only from inside it.
  if (visibility !== "public" && `${owner}/${name}` !== repository) {
    return { verdict: "fix", text: `action ${action}: ${owner}/${name} is ${visibility}; uses: needs it public` };
  }

  return { verdict: "ok", text: `action ${action} is reachable` };
};

const pullRequestFinding = ({ run, cwd, repository }: { run: Run; cwd: string; repository: string }): Finding => {
  const allowed = ask({
    run,
    cwd,
    args: ["api", `repos/${repository}/actions/permissions/workflow`, "--jq", ".can_approve_pull_request_reviews"],
  });

  if (allowed === "true") return { verdict: "ok", text: "Actions may open pull requests" };

  if (allowed === "false") {
    return {
      verdict: "fix",
      text: `Actions may not open pull requests, which the bridge does at the end of an iteration; allow it in ${settingsPage}`,
    };
  }

  // The API answers only to admins, so most people running this land here.
  return { verdict: "?", text: `Actions may open pull requests: cannot tell without admin rights; see ${settingsPage}` };
};

const approvalNote: Finding = {
  verdict: "note",
  text: "runs started by the bridge's own commits wait for approval while it writes with GITHUB_TOKEN; pass a GitHub App or personal token as the action's token input to avoid it",
};

export const diagnose = ({ cwd, run }: { cwd: string; run: Run }): Finding[] => {
  const root = repositoryRoot({ from: cwd });
  const settings = configuration({ from: cwd });
  const base = baseBranch({ from: cwd });
  const action = settings.action ?? defaultAction;
  const gh = ghFinding({ run, cwd: root });
  const repository =
    gh.verdict === "ok"
      ? (settings.repository ??
        ask({ run, cwd: root, args: ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"] }))
      : null;
  const unknown = (text: string): Finding => ({ verdict: "?", text: `${text}: cannot tell without gh` });

  return [
    gh,
    repository ? baseFinding({ run, cwd: root, repository, base }) : unknown("base"),
    workflowFinding({ root, base }),
    repository ? actionFinding({ run, cwd: root, repository, action }) : unknown(`action ${action}`),
    repository ? pullRequestFinding({ run, cwd: root, repository }) : unknown("Actions may open pull requests"),
    approvalNote,
  ];
};

export const report = (findings: Finding[]): string =>
  findings.map(({ verdict, text }) => `${verdict.padEnd(6)}${text}\n`).join("");

export const run = async ({ cwd }: { argv: string[]; cwd: string }): Promise<number> => {
  const findings = diagnose({ cwd, run: shellRun });

  process.stdout.write(report(findings));

  return findings.some((finding) => finding.verdict === "fix") ? 1 : 0;
};
```

Run `bunx biome format --write src/commands/doctor.ts` once it is written: the long lines above
are wrapped by the formatter, not by hand.

In `src/commands/init.ts`, import `{ diagnose as examine, report }` from `./doctor` and
`shellRun` from `../default-branch` (already imported by task 2), and replace `run`:

```ts
const doctorReport = ({ cwd }: { cwd: string }): string =>
  report(examine({ cwd, run: shellRun }));

// A repository is adopted even when a setting is off: several checks need rights or a network
// the adopter may not have yet, so the report informs and never refuses.
export const run = async ({
  argv,
  cwd,
  diagnose = doctorReport,
}: {
  argv: string[];
  cwd: string;
  diagnose?: (input: { cwd: string }) => string;
}): Promise<number> => {
  const code = existsSync(contentRoot({ from: cwd }))
    ? await install({ argv, cwd })
    : await adopt({ argv, cwd });

  if (code === 0 && !argv.includes("--no-doctor")) {
    process.stdout.write(`\nDoctor:\n${diagnose({ cwd })}`);
  }

  return code;
};
```

In `bin/ccgh`, add `import { run as doctor } from "../src/commands/doctor";`, `doctor,` in
`commands`, the usage line `"  ccgh doctor",`, and change the `init` usage line to
`"  ccgh init [--from <owner/repo@ref>] [--no-doctor]",`.

In `README.md`, after the paragraph on installing Bun, add a paragraph: `ccgh doctor` reports,
without changing anything, whether `gh` is installed and signed in, whether `base` matches the
default branch on GitHub and the generated workflows, whether the action can be reached, and
whether Actions may open pull requests (readable by admins only). `ccgh init` prints the same
report when it finishes. It also notes that runs started by the bridge's own commits wait for
approval while the bridge writes with `GITHUB_TOKEN`, and that a GitHub App or personal token
passed as the action's `token` input avoids it.

- [ ] **Run the tests to verify they pass**

```bash
bun test src/commands/doctor.test.ts src/commands/init.test.ts
bun bin/ccgh doctor
bun run verify
```

Expected: PASS. In this repository `bun bin/ccgh doctor` prints `ok` for `gh`, the base, the
workflows and the action (`./`), `?` or `ok` for the pull request setting depending on the
account's rights, and the note.

- [ ] **Commit**

```bash
git add src/commands/doctor.ts src/commands/doctor.test.ts src/commands/init.ts src/commands/init.test.ts bin/ccgh README.md
git commit -m "Report what an adopted repository depends on with ccgh doctor"
```
