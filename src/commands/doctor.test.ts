import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { linkPackage, withRefusedBiome } from "../../tests/host";
import { minimumClaudeCode } from "../claude-code";
import { type Run, shellRun } from "../default-branch";
import type { HookState } from "../git-hooks";
import { diagnose, exitCode, type Finding, report } from "./doctor";
import { run as init } from "./init";

let root = "";

const configure = (settings: Record<string, unknown>) =>
  writeFile(join(root, "ccgh.json"), `${JSON.stringify(settings)}\n`, "utf8");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-doctor-"));
  await mkdir(join(root, ".git"));
  await mkdir(join(root, ".github", "workflows"), { recursive: true });
  await configure({ repository: "o/r", action: "Hova25/ccgh-bridge@v1", check: [] });
  await writeFile(
    join(root, ".github", "workflows", "ccgh-validate.yml"),
    "on:\n  pull_request:\n    branches: [main]\n",
    "utf8",
  );
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const permission =
  "gh api repos/o/r/actions/permissions/workflow --jq .can_approve_pull_request_reviews";
const ownerType = "gh api repos/o/r --jq .owner.type";
const organizationPermission =
  "gh api orgs/o/actions/permissions/workflow --jq .can_approve_pull_request_reviews";
const reads =
  /^(claude --version$|gh (--version|auth status|api (repos|orgs)\/\S+ --jq \S+|repo view))/;
const branchChecks =
  "gh api repos/o/r/branches/main --jq [.protection.required_status_checks|(.contexts//[])[],((.checks//[])[]|.context)]";
const ruleChecks =
  'gh api repos/o/r/rules/branches/main?per_page=100 --jq [.[]|select(.type=="required_status_checks")|(.parameters.required_status_checks//[])[].context]';

const mergeQuestion =
  "gh api repos/o/r --jq {squash:.allow_squash_merge,rebase:.allow_rebase_merge,merge:.allow_merge_commit,deleted:.delete_branch_on_merge}";
const mergeAnswer = (changes: Record<string, boolean | null | undefined> = {}): string =>
  JSON.stringify({ squash: false, rebase: false, merge: true, deleted: true, ...changes });

const active = (): HookState => "active";

// Every command answers as a healthy repository would, unless an answer overrides it. An answer
// that is an Error is thrown, the way a failing command throws; a command nobody described fails
// the same way, so the doctor cannot quietly start asking something new.
const world = (overrides: Record<string, string | Error> = {}): Run & { asked: string[] } => {
  const asked: string[] = [];
  const healthy: Record<string, string> = {
    "claude --version": `${minimumClaudeCode} (Claude Code)`,
    "gh --version": "gh version 2.80.0",
    "gh auth status": "Logged in",
    "gh api repos/o/r --jq .default_branch": "main",
    "gh api repos/Hova25/ccgh-bridge --jq .visibility": "public",
    "gh api repos/Hova25/ccgh-bridge/commits/v1 --jq .sha": "abc123",
    [permission]: "true",
    [ownerType]: "User",
    [organizationPermission]: "true",
    [branchChecks]: '["validate"]',
    [ruleChecks]: "[]",
    [mergeQuestion]: mergeAnswer(),
  };
  const run: Run = ({ command, args }) => {
    const line = [command, ...args].join(" ");
    const answer = overrides[line] ?? healthy[line] ?? new Error(`unexpected: ${line}`);

    asked.push(line);

    if (answer instanceof Error) throw answer;

    return answer;
  };

  return Object.assign(run, { asked });
};

const verdicts = (findings: Finding[]) => findings.map((finding) => finding.verdict);

describe("ccgh doctor", () => {
  it("finds nothing to fix in a healthy repository, and still notes the approval", () => {
    const findings = diagnose({ cwd: root, gitHook: active, run: world() });

    expect(verdicts(findings)).toEqual([...Array(9).fill("ok"), "note"]);
    expect(findings.at(-1)?.text).toContain("GITHUB_TOKEN");
    // On a branch with no open pull request the bridge's commits start nothing to approve.
    expect(findings.at(-1)?.text).toContain("whose pull request is open");
  });

  it("says nothing of a formatter that starts", async () => {
    await linkPackage({ home: root, name: "@biomejs/biome" });
    await writeFile(join(root, "biome.json"), "{}", "utf8");

    expect(report(diagnose({ cwd: root, gitHook: active, run: world() }))).not.toContain("biome");
  });

  it.skipIf(process.platform !== "win32")("warns when Windows refuses the formatter", async () => {
    await linkPackage({ home: root, name: "@biomejs/biome" });
    await writeFile(join(root, "biome.json"), "{}", "utf8");

    const { program, result } = await withRefusedBiome(() =>
      diagnose({ cwd: root, gitHook: active, run: world() }),
    );
    const refused = result.filter(({ text }) => text.includes(`did not start ${program}.`));

    expect(verdicts(refused)).toEqual(["warn"]);
  });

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

  it("says how to install gh, and cannot tell the rest without it", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh --version": new Error("ENOENT") }),
    });

    expect(findings[0]).toEqual({
      verdict: "fix",
      text: "gh is not installed; install it from https://cli.github.com",
    });
    expect(verdicts(findings)).toEqual(["fix", "?", "ok", "?", "?", "ok", "?", "ok", "?", "note"]);
  });

  it("says how to sign in when gh is signed out", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh auth status": new Error("not logged in") }),
    });

    expect(findings[0]?.verdict).toBe("fix");
    expect(findings[0]?.text).toContain("gh auth login");
  });

  it("reports a base that disagrees with GitHub, and says what to write", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh api repos/o/r --jq .default_branch": "trunk" }),
    });

    expect(findings[1]).toEqual({
      verdict: "fix",
      text: 'base: ccgh.json says main, GitHub says trunk; set "base": "trunk" and run ccgh init',
    });
  });

  it("reports a base that is not a plain branch name, without asking GitHub about it", async () => {
    await configure({ repository: "o/r", base: "a b" });

    const findings = diagnose({ cwd: root, gitHook: active, run: world() });

    expect(findings[1]?.verdict).toBe("fix");
    expect(findings[1]?.text).toContain("is not a plain branch name");
  });

  it("reports workflows written for another branch than the base", async () => {
    await configure({ repository: "o/r", base: "trunk", action: "Hova25/ccgh-bridge@v1" });

    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh api repos/o/r --jq .default_branch": "trunk" }),
    });

    expect(findings[2]).toEqual({
      verdict: "fix",
      text: "workflows: ccgh-validate.yml triggers on main, base is trunk; run ccgh init",
    });
  });

  it("cannot tell the workflows before init wrote them", async () => {
    await rm(join(root, ".github"), { recursive: true });

    expect(diagnose({ cwd: root, gitHook: active, run: world() })[2]?.verdict).toBe("?");
  });

  it("reports a private action, which uses: cannot reach from another repository", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh api repos/Hova25/ccgh-bridge --jq .visibility": "private" }),
    });

    expect(findings[3]?.verdict).toBe("fix");
    expect(findings[3]?.text).toContain("private");
  });

  it("reports an action ref that does not exist", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({
        "gh api repos/Hova25/ccgh-bridge/commits/v1 --jq .sha": new Error("HTTP 404"),
      }),
    });

    expect(findings[3]?.verdict).toBe("fix");
    expect(findings[3]?.text).toContain("v1 does not exist");
  });

  // The API finds the commit a shortened one names; Actions refuses the same reference.
  it("reports an action pinned to a shortened commit, and gives the full one", async () => {
    const full = "e87519ad8dc85c7e8a8cf51e22c958eaa72280d5";
    const commit = "gh api repos/Hova25/ccgh-bridge/commits/e87519a --jq .sha";

    await configure({ repository: "o/r", action: "Hova25/ccgh-bridge@e87519a", check: [] });

    expect(diagnose({ cwd: root, gitHook: active, run: world({ [commit]: full }) })).toContainEqual(
      {
        verdict: "fix",
        text: `action Hova25/ccgh-bridge@e87519a names a shortened commit, which GitHub Actions refuses; run ccgh init --from Hova25/ccgh-bridge@${full}`,
      },
    );
  });

  it("cannot tell a shortened commit from a tag without gh, and says so", async () => {
    await configure({ repository: "o/r", action: "Hova25/ccgh-bridge@e87519a", check: [] });

    const missing = world({ "gh --version": new Error("not found") });

    expect(diagnose({ cwd: root, gitHook: active, run: missing })).toContainEqual({
      verdict: "?",
      text: expect.stringContaining("looks like a shortened commit"),
    });
  });

  it("accepts the repository's own action by path", async () => {
    await configure({ repository: "o/r", action: "./" });

    expect(diagnose({ cwd: root, gitHook: active, run: world() })[3]?.verdict).toBe("ok");
  });

  it("refuses to put an action or a repository it cannot parse into a GitHub request", async () => {
    await configure({ repository: "o/../../x", action: "a/b@../../y" });

    const run = world();
    const findings = diagnose({ cwd: root, gitHook: active, run });

    expect(findings[1]?.verdict).toBe("fix");
    expect(findings[3]?.verdict).toBe("fix");
    expect(run.asked.join("\n")).not.toContain("..");
  });

  it("asks GitHub which repository it is when ccgh.json does not say", async () => {
    await configure({ check: [] });

    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ "gh repo view --json nameWithOwner --jq .nameWithOwner": "o/r" }),
    });

    expect(verdicts(findings)).toEqual([...Array(9).fill("ok"), "note"]);
  });

  it("says which key to add when GitHub cannot tell which repository this is", async () => {
    await configure({ check: [] });

    const findings = diagnose({ cwd: root, gitHook: active, run: world() });

    expect(verdicts(findings)).toEqual(["ok", "?", "ok", "?", "?", "ok", "?", "ok", "?", "note"]);

    for (const finding of [findings[1], findings[3], findings[4]]) {
      expect(finding?.text).toContain('add "repository": "<owner>/<name>" to ccgh.json');
      expect(finding?.text).not.toContain("without gh");
    }
  });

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

  it("names the organization that says no even when the repository answers too", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({
        [permission]: "false",
        [ownerType]: "Organization",
        [organizationPermission]: "false",
      }),
    });

    expect(findings[4]?.verdict).toBe("fix");
    expect(findings[4]?.text).toStartWith("the organization o does not let Actions");
  });

  it("reads no organization when it cannot tell who owns the repository", () => {
    const run = world({
      [permission]: new Error("HTTP 403"),
      [ownerType]: new Error("HTTP 404"),
      [organizationPermission]: "false",
    });
    const findings = diagnose({ cwd: root, gitHook: active, run });

    expect(findings[4]?.verdict).toBe("?");
    expect(findings[4]?.text).not.toContain("organization");
    expect(run.asked).not.toContain(organizationPermission);
  });

  it("reports a ccgh.json it cannot read rather than guessing around it", async () => {
    await writeFile(join(root, "ccgh.json"), "{ nope", "utf8");

    const findings = diagnose({ cwd: root, gitHook: active, run: world() });

    expect(findings[0]?.verdict).toBe("fix");
    expect(findings[0]?.text).toContain("ccgh.json is not valid JSON");
  });

  it("says the git hooks run when both are active", () => {
    expect(diagnose({ cwd: root, gitHook: active, run: world() })[5]).toEqual({
      verdict: "ok",
      text: "git hooks run before a commit and before a push",
    });
  });

  it("notes each git hook that is missing, and that CI alone checks then, without a fix", () => {
    const withoutPush = diagnose({
      cwd: root,
      gitHook: (name) => (name === "pre-push" ? "absent" : "active"),
      run: world(),
    });
    const withoutEither = diagnose({ cwd: root, gitHook: () => "absent", run: world() });

    expect(withoutPush[5]).toEqual({
      verdict: "note",
      text: "git hooks: nothing runs before a push, so CI alone checks what is pushed",
    });
    expect(withoutEither[5]).toEqual({
      verdict: "note",
      text: "git hooks: nothing runs before a commit, so CI alone checks commits made outside Claude Code; nothing runs before a push, so CI alone checks what is pushed",
    });
  });

  it("cannot tell the git hooks when git cannot say", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: (name) => (name === "pre-commit" ? "unknown" : "active"),
      run: world(),
    });

    expect(findings[5]).toEqual({
      verdict: "?",
      text: "git hooks: cannot tell whether a hook runs before a commit",
    });
  });

  it("reads the hooks of the repository itself when no reader is given", async () => {
    await rm(join(root, ".git"), { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: root, stdio: "pipe" });

    const findings = diagnose({ cwd: root, run: world() });

    expect(findings[5]?.verdict).toBe("note");
    expect(findings[5]?.text).toContain("nothing runs before a commit");
  });

  it("says the base branch requires validate, through its protection or a ruleset", () => {
    const byRuleset = world({ [branchChecks]: "[]", [ruleChecks]: '["validate"]' });

    expect(diagnose({ cwd: root, gitHook: active, run: world() })[6]).toEqual({
      verdict: "ok",
      text: "main requires the validate check",
    });
    expect(diagnose({ cwd: root, gitHook: active, run: byRuleset })[6]?.verdict).toBe("ok");
  });

  it("warns, asks for a ruleset and says what it costs, when no check named validate is required", () => {
    const findings = diagnose({
      cwd: root,
      gitHook: active,
      run: world({ [branchChecks]: '["build"]', [ruleChecks]: '["Validate"]' }),
    });
    const text = findings[6]?.text ?? "";

    expect(findings[6]?.verdict).toBe("warn");
    expect(text).toContain("main does not require the validate check");
    expect(text).toContain("Settings > Rules > Rulesets > New ruleset > New branch ruleset");
    expect(text).toContain('untick "Require branches to be up to date before merging"');
    expect(text).toContain(
      "validate stays pending on a pull request whose last commit is the bridge's",
    );
  });

  it("cannot tell the required check when a read fails and the other requires nothing", () => {
    const failing = world({ [branchChecks]: "[]", [ruleChecks]: new Error("HTTP 403") });
    const garbled = world({ [branchChecks]: "[1]" });
    const enough = world({ [branchChecks]: new Error("HTTP 403"), [ruleChecks]: '["validate"]' });

    expect(diagnose({ cwd: root, gitHook: active, run: failing })[6]?.verdict).toBe("?");
    expect(diagnose({ cwd: root, gitHook: active, run: garbled })[6]?.verdict).toBe("?");
    expect(diagnose({ cwd: root, gitHook: active, run: enough })[6]?.verdict).toBe("ok");
  });

  it("says a private repository on a free plan cannot require the check", () => {
    const refused = new Error(
      "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)",
    );
    const run = world({ [branchChecks]: "[]", [ruleChecks]: refused });
    const finding = diagnose({ cwd: root, gitHook: active, run })[6];

    expect(finding?.verdict).toBe("note");
    expect(finding?.text).toContain("main cannot require the validate check");
    expect(finding?.text).toContain("nothing stops a push straight to main");
  });

  it("warns while nobody has chosen the checks, and says nothing once they are", async () => {
    const about = (findings: Finding[]) =>
      findings.filter(({ text }) => text.startsWith("check is missing"));
    const settings = { repository: "o/r", action: "Hova25/ccgh-bridge@v1" };

    await configure(settings);
    expect(verdicts(about(diagnose({ cwd: root, gitHook: active, run: world() })))).toEqual([
      "warn",
    ]);

    for (const check of [[], ["bun run lint"]]) {
      await configure({ ...settings, check });
      expect(about(diagnose({ cwd: root, gitHook: active, run: world() }))).toEqual([]);
    }
  });

  it("notes that merged branches are kept, and only when GitHub says so", () => {
    const about = (answer: string | Error) =>
      diagnose({ cwd: root, gitHook: active, run: world({ [mergeQuestion]: answer }) }).filter(
        ({ text }) => text.includes("--delete-branch-on-merge"),
      );

    expect(verdicts(about(mergeAnswer({ deleted: false })))).toEqual(["note"]);
    expect(about(mergeAnswer({ deleted: true }))).toEqual([]);
    expect(about(mergeAnswer({ deleted: null }))).toEqual([]);
    expect(about(new Error("HTTP 403"))).toEqual([]);
  });

  describe("how pull requests may merge", () => {
    const about = (answer: string | Error) =>
      diagnose({ cwd: root, gitHook: active, run: world({ [mergeQuestion]: answer }) }).slice(
        8,
        -1,
      );
    const forbid = "gh repo edit o/r --enable-squash-merge=false --enable-rebase-merge=false";
    const hidden = mergeAnswer({ squash: null, rebase: null, merge: null, deleted: null });

    it("is ok when only a merge commit is allowed", () => {
      expect(about(mergeAnswer())).toEqual([
        { verdict: "ok", text: "pull requests of o/r can merge only with a merge commit" },
      ]);
    });

    it.each([
      { allowed: { squash: true }, named: "by squash," },
      { allowed: { rebase: true }, named: "by rebase," },
      { allowed: { squash: true, rebase: true }, named: "by squash or rebase," },
    ])("warns when they may merge $named and gives the command that forbids it", (example) => {
      const findings = about(mergeAnswer(example.allowed));

      expect(verdicts(findings)).toEqual(["warn"]);
      expect(findings[0]?.text).toContain(example.named);
      expect(findings[0]?.text).toEndWith(`run ${forbid}`);
    });

    it("warns when merge commits are refused", () => {
      const findings = about(mergeAnswer({ merge: false }));

      expect(verdicts(findings)).toEqual(["warn"]);
      expect(findings[0]?.text).toEndWith("run gh repo edit o/r --enable-merge-commit");
    });

    it("allows merge commits before it forbids the rest, so a way to merge always stays", () => {
      const findings = about(mergeAnswer({ squash: true, merge: false }));

      expect(verdicts(findings)).toEqual(["warn", "warn"]);
      expect(findings[0]?.text).toContain("--enable-merge-commit");
      expect(findings[1]?.text).toContain(forbid);
    });

    it("says why it cannot tell when GitHub hides the settings, and strict still passes", () => {
      const findings = about(hidden);

      expect(verdicts(findings)).toEqual(["?"]);
      expect(findings[0]?.text).toContain("GitHub shows them only with write access to o/r");
      expect(exitCode({ findings, strict: true })).toBe(0);
    });

    it("says something else when gh fails or answers nonsense", () => {
      for (const answer of [new Error("HTTP 502"), "", "not json", "null", "[]"]) {
        const findings = about(answer);

        expect(verdicts(findings)).toEqual(["?"]);
        expect(findings[0]?.text).toContain("gh could not read the settings of o/r");
        expect(findings[0]?.text).not.toContain("write access");
      }
    });

    it("asks for the four settings at once", () => {
      const run = world();

      diagnose({ cwd: root, gitHook: active, run });

      expect(run.asked.filter((line) => /allow_|delete_branch/.test(line))).toEqual([
        mergeQuestion,
      ]);
    });
  });

  it("warns when the file that enables ccgh for the project is not tracked", async () => {
    const question = "git ls-files -- .claude/settings.json";
    const about = (answer: string | Error) =>
      diagnose({ cwd: root, gitHook: active, run: world({ [question]: answer }) }).filter(
        ({ text }) => text.includes(".claude/settings.json"),
      );
    const settings = (enabledPlugins: Record<string, boolean>) =>
      writeFile(join(root, ".claude", "settings.json"), JSON.stringify({ enabledPlugins }), "utf8");

    await mkdir(join(root, ".claude"));
    await settings({ "ccgh@ccgh-bridge": true });

    expect(verdicts(about(""))).toEqual(["warn"]);
    expect(about("")[0]?.text).toContain("worktree");
    expect(about("")[0]?.text).toContain("git add .claude/settings.json");
    expect(about(".claude/settings.json")).toEqual([]);
    expect(verdicts(about(new Error("not a repository")))).toEqual(["?"]);

    await settings({ "ccgh@ccgh-bridge": false, "other@market": true });
    expect(about("")).toEqual([]);
  });

  // A warning is not a breakage: only a fix fails the command, unless --strict asks for more.
  it("still reports everything else when claude cannot be asked", () => {
    const run = world({ "claude --version": new Error("not found") });
    const findings = diagnose({ cwd: root, gitHook: active, run });

    expect(verdicts(findings).filter((verdict) => verdict === "?")).toHaveLength(1);
    expect(verdicts(findings).filter((verdict) => verdict === "ok")).toHaveLength(8);
  });

  it("exits 1 on a fix, and on a warning only when strict", () => {
    const warned: Finding[] = [
      { verdict: "ok", text: "a" },
      { verdict: "warn", text: "b" },
      { verdict: "note", text: "c" },
    ];

    expect(exitCode({ findings: warned, strict: false })).toBe(0);
    expect(exitCode({ findings: warned, strict: true })).toBe(1);
    expect(exitCode({ findings: [{ verdict: "fix", text: "d" }], strict: false })).toBe(1);
    expect(exitCode({ findings: [{ verdict: "note", text: "e" }], strict: true })).toBe(0);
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

describe("ccgh doctor on what the checks need", () => {
  const action = ".github/actions/ccgh-setup/action.yml";
  const workflow = ".github/workflows/ccgh-validate.yml";

  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

  const add = async (...files: string[]) => {
    for (const file of files) {
      await mkdir(dirname(join(root, file)), { recursive: true });
      await writeFile(join(root, file), "", "utf8");
    }

    git("add", "--", ...files);
  };

  const check = (commands?: string[]) =>
    configure({ repository: "o/r", action: "Hova25/ccgh-bridge@v1", check: commands });

  // git answers for real, on a real index; everything else answers as a healthy repository.
  const about = (overrides: Record<string, string | Error> = {}) => {
    const others = world(overrides);
    const run: Run = (input) =>
      input.command === "git" && !("git" in overrides) ? shellRun(input) : others(input);

    return diagnose({ cwd: root, gitHook: active, run }).filter(({ text }) =>
      /ccgh-setup|what the checks need/.test(text),
    );
  };

  beforeEach(async () => {
    await rm(join(root, ".git"), { recursive: true });
    git("init", "-q", "-b", "main");
    await check(["bun run verify"]);
  });

  it.each([
    ["pyproject.toml", "Python"],
    ["tools/requirements-dev.txt", "Python"],
    ["build.gradle", "a JDK"],
    ["android/settings.gradle.kts", "a JDK"],
    ["native/Cargo.toml", "Rust"],
  ])("notes that %s may need %s", async (file, name) => {
    await add(file);

    const findings = about();

    expect(verdicts(findings)).toEqual(["note"]);
    expect(findings[0]?.text).toStartWith(`${file}: `);
    expect(findings[0]?.text).toContain(`may need ${name}`);
    expect(findings[0]?.text).toContain("changes with the image");
    expect(findings[0]?.text).toContain(action);
  });

  it("says nothing of a file git ignores, of one it does not track, or of another name", async () => {
    await writeFile(join(root, ".gitignore"), "vendor/\n", "utf8");
    await mkdir(join(root, "vendor"));
    await writeFile(join(root, "vendor", "Cargo.toml"), "", "utf8");
    await writeFile(join(root, "pyproject.toml"), "", "utf8");
    await add("docs/my-Cargo.toml", "docs/requirements.md");

    expect(about()).toEqual([]);
  });

  it("says nothing, and asks git nothing, when there is nothing to check", async () => {
    await add("Cargo.toml", action);

    for (const commands of [[], undefined]) {
      await check(commands);
      expect(about({ git: new Error("asked") })).toEqual([]);
    }
  });

  it("gives one note a language, naming the file closest to the root and counting the others", async () => {
    await add(
      "z/Cargo.toml",
      "b/Cargo.toml",
      "a/deep/Cargo.toml",
      "x/pyproject.toml",
      "x/requirements.txt",
    );

    const findings = about();

    expect(verdicts(findings)).toEqual(["note", "note"]);
    expect(findings[0]?.text).toStartWith("x/pyproject.toml and 1 more: ");
    expect(findings[1]?.text).toStartWith("b/Cargo.toml and 2 more: ");
  });

  it.each(["rust-toolchain.toml", "rust-toolchain"])(
    "says nothing of Rust when %s is at the root",
    async (file) => {
      await add("native/Cargo.toml", file);

      expect(about()).toEqual([]);
    },
  );

  // `check` runs from the root, and rustup looks for the file from there upwards.
  it.each(["native/rust-toolchain.toml", "other/rust-toolchain.toml"])(
    "still notes Rust when only %s is there",
    async (file) => {
      await add("native/Cargo.toml", file);

      expect(verdicts(about())).toEqual(["note"]);
      expect(about()[0]?.text).toContain("rust-toolchain.toml at the root");
    },
  );

  it("does not take the file that fixes Rust for one that fixes Python", async () => {
    await add("pyproject.toml", "rust-toolchain.toml");

    expect(verdicts(about())).toEqual(["note"]);
    expect(about()[0]?.text).not.toContain("rust-toolchain");
  });

  it.each([action, action.replace(".yml", ".yaml")])(
    "asks for ccgh init when %s is there and the workflow does not call it",
    async (file) => {
      await add("Cargo.toml", file);

      expect(about()).toEqual([
        {
          verdict: "fix",
          text: `${file} is there and ccgh-validate.yml does not call it; run ccgh init`,
        },
      ]);
    },
  );

  // What init writes and what doctor looks for would otherwise part without anyone noticing.
  describe("once ccgh init has written the step", () => {
    beforeEach(async () => {
      // On a repository without a commit, or without content, init would start or adopt a project.
      await add("Cargo.toml", action, "docs/ccgh-bridge/bridge/index.md");
      git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "x");
      // init refuses the one written above, which does not carry its first line.
      await rm(join(root, workflow));
      await init({ argv: [], cwd: root, diagnose: () => "" });
    });

    it("recognises it", async () => {
      expect(await readFile(join(root, workflow), "utf8")).toContain("ccgh-setup");
      expect(about()).toEqual([]);
    });

    // git still lists a file deleted from the disk alone, so init keeps the step. The commit that
    // records the deletion is the one that breaks validate, and doctor says so once it is staged.
    it("catches an action deleted without telling git before ccgh init", async () => {
      await rm(join(root, action));
      await init({ argv: [], cwd: root, diagnose: () => "" });
      expect(await readFile(join(root, workflow), "utf8")).toContain("ccgh-setup");

      git("add", "-A");
      expect(verdicts(about())).toEqual(["fix"]);
      expect(about()[0]?.text).toContain("so validate fails");

      await init({ argv: [], cwd: root, diagnose: () => "" });
      expect(verdicts(about())).toEqual(["note"]);
    });

    it("says that validate fails when git no longer tracks the action", () => {
      git("rm", "-q", "--cached", action);

      expect(about()).toEqual([
        {
          verdict: "fix",
          text: "ccgh-validate.yml calls .github/actions/ccgh-setup, which git does not track, so validate fails; git add the action, or run ccgh init to drop the step",
        },
      ]);
    });
  });

  it("counts as absent an action git does not track and no workflow calls", async () => {
    await add("Cargo.toml", action);
    git("rm", "-q", "--cached", action);

    expect(verdicts(about())).toEqual(["note"]);
  });

  it("leaves a workflow that is not written yet to the line about workflows", async () => {
    await add(action);
    await rm(join(root, workflow));

    expect(about()).toEqual([]);
  });

  it("cannot tell when git does not answer", () => {
    expect(verdicts(about({ git: new Error("not a repository") }))).toEqual(["?"]);
  });
});

describe("ccgh doctor on the commits", () => {
  const validate = (command: string) =>
    writeFile(
      join(root, ".github", "workflows", "ccgh-validate.yml"),
      `on:\n  pull_request:\n    branches: [main]\njobs:\n  validate:\n    steps:\n      - with:\n          command: ${command}\n`,
      "utf8",
    );
  const about = () =>
    diagnose({ cwd: root, gitHook: active, run: world() }).filter(({ text }) =>
      text.includes("commits.ci"),
    );

  it("asks for ccgh init when ccgh.json and the workflow disagree", async () => {
    await configure({ repository: "o/r", check: [], commits: { ci: true } });
    expect(verdicts(about())).toEqual(["fix"]);
    expect(about()[0]?.text).toContain("does not judge the commits; run ccgh init");

    await configure({ repository: "o/r", check: [] });
    await validate("commits");
    expect(verdicts(about())).toEqual(["fix"]);
    expect(about()[0]?.text).toContain("run ccgh init to drop the step");
  });

  it("says nothing when they agree, or when there is no workflow yet", async () => {
    await validate("require-a-home");
    expect(about()).toEqual([]);

    await configure({ repository: "o/r", check: [], commits: { ci: true } });
    await validate("commits");
    expect(about()).toEqual([]);

    await rm(join(root, ".github", "workflows", "ccgh-validate.yml"));
    expect(about()).toEqual([]);
  });
});

describe("ccgh doctor on a commit-msg git hook", () => {
  const about = (messageHook?: () => HookState) =>
    diagnose({ cwd: root, gitHook: active, messageHook, run: world() }).filter(({ text }) =>
      text.includes("commit-msg"),
    );

  it("notes that the convention leaves the messages to the hook, and how to have both", async () => {
    for (const settings of [{}, { commits: { convention: true } }]) {
      await configure({ repository: "o/r", check: [], ...settings });
      expect(verdicts(about(active)), JSON.stringify(settings)).toEqual(["note"]);
      expect(about(active)[0]?.text).toContain('"commits": { "convention": "always" }');
    }
  });

  it("says nothing once the project has chosen, nor when the hook is not seen to run", async () => {
    for (const convention of ["always", false]) {
      await configure({ repository: "o/r", check: [], commits: { convention } });
      expect(about(active), String(convention)).toEqual([]);
    }

    await configure({ repository: "o/r", check: [] });
    expect(about(() => "absent")).toEqual([]);
    expect(about(() => "unknown")).toEqual([]);
  });

  it("asks git itself when nobody answers for it", async () => {
    await configure({ repository: "o/r", check: [] });
    execFileSync("git", ["init", "-q"], { cwd: root });
    await mkdir(join(root, ".git", "hooks"), { recursive: true });
    await writeFile(join(root, ".git", "hooks", "commit-msg"), "#!/bin/sh\nexit 0\n", {
      mode: 0o755,
    });

    expect(verdicts(about())).toEqual(["note"]);
  });
});
