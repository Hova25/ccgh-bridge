import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Run } from "../default-branch";
import { diagnose, type Finding, report } from "./doctor";

let root = "";

const configure = (settings: Record<string, unknown>) =>
  writeFile(join(root, "ccgh.json"), `${JSON.stringify(settings)}\n`, "utf8");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-doctor-"));
  await mkdir(join(root, ".git"));
  await mkdir(join(root, ".github", "workflows"), { recursive: true });
  await configure({ repository: "o/r", action: "Hova25/ccgh-bridge@v1" });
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

// Every command answers as a healthy repository would, unless an answer overrides it. An answer
// that is an Error is thrown, the way a failing command throws; a command nobody described fails
// the same way, so the doctor cannot quietly start asking something new.
const world = (overrides: Record<string, string | Error> = {}): Run & { asked: string[] } => {
  const asked: string[] = [];
  const healthy: Record<string, string> = {
    "gh --version": "gh version 2.80.0",
    "gh auth status": "Logged in",
    "gh api repos/o/r --jq .default_branch": "main",
    "gh api repos/Hova25/ccgh-bridge --jq .visibility": "public",
    "gh api repos/Hova25/ccgh-bridge/commits/v1 --jq .sha": "abc123",
    [permission]: "true",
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
    const findings = diagnose({ cwd: root, run: world() });

    expect(verdicts(findings)).toEqual(["ok", "ok", "ok", "ok", "ok", "note"]);
    expect(findings.at(-1)?.text).toContain("GITHUB_TOKEN");
    // On a branch with no open pull request the bridge's commits start nothing to approve.
    expect(findings.at(-1)?.text).toContain("whose pull request is open");
  });

  it("only reads: it never asks gh or git to change anything", () => {
    const run = world();

    diagnose({ cwd: root, run });

    for (const line of run.asked) {
      expect(line, line).toMatch(/^gh (--version|auth status|api repos\/\S+ --jq \S+|repo view)/);
      expect(line, line).not.toMatch(/-X|--method|-f |--field/);
    }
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

    expect(findings[0]?.verdict).toBe("fix");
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

  it("reports a base that is not a plain branch name, without asking GitHub about it", async () => {
    await configure({ repository: "o/r", base: "a b" });

    const findings = diagnose({ cwd: root, run: world() });

    expect(findings[1]?.verdict).toBe("fix");
    expect(findings[1]?.text).toContain("is not a plain branch name");
  });

  it("reports workflows written for another branch than the base", async () => {
    await configure({ repository: "o/r", base: "trunk", action: "Hova25/ccgh-bridge@v1" });

    const findings = diagnose({
      cwd: root,
      run: world({ "gh api repos/o/r --jq .default_branch": "trunk" }),
    });

    expect(findings[2]).toEqual({
      verdict: "fix",
      text: "workflows: ccgh-validate.yml triggers on main, base is trunk; run ccgh init",
    });
  });

  it("cannot tell the workflows before init wrote them", async () => {
    await rm(join(root, ".github"), { recursive: true });

    expect(diagnose({ cwd: root, run: world() })[2]?.verdict).toBe("?");
  });

  it("reports a private action, which uses: cannot reach from another repository", () => {
    const findings = diagnose({
      cwd: root,
      run: world({ "gh api repos/Hova25/ccgh-bridge --jq .visibility": "private" }),
    });

    expect(findings[3]?.verdict).toBe("fix");
    expect(findings[3]?.text).toContain("private");
  });

  it("reports an action ref that does not exist", () => {
    const findings = diagnose({
      cwd: root,
      run: world({
        "gh api repos/Hova25/ccgh-bridge/commits/v1 --jq .sha": new Error("HTTP 404"),
      }),
    });

    expect(findings[3]?.verdict).toBe("fix");
    expect(findings[3]?.text).toContain("v1 does not exist");
  });

  it("accepts the repository's own action by path", async () => {
    await configure({ repository: "o/r", action: "./" });

    expect(diagnose({ cwd: root, run: world() })[3]?.verdict).toBe("ok");
  });

  it("refuses to put an action or a repository it cannot parse into a GitHub request", async () => {
    await configure({ repository: "o/../../x", action: "a/b@../../y" });

    const run = world();
    const findings = diagnose({ cwd: root, run });

    expect(findings[1]?.verdict).toBe("fix");
    expect(findings[3]?.verdict).toBe("fix");
    expect(run.asked.join("\n")).not.toContain("..");
  });

  it("asks GitHub which repository it is when ccgh.json does not say", async () => {
    await configure({});

    const findings = diagnose({
      cwd: root,
      run: world({ "gh repo view --json nameWithOwner --jq .nameWithOwner": "o/r" }),
    });

    expect(verdicts(findings)).toEqual(["ok", "ok", "ok", "ok", "ok", "note"]);
  });

  it("says which key to add when GitHub cannot tell which repository this is", async () => {
    await configure({});

    const findings = diagnose({ cwd: root, run: world() });

    expect(verdicts(findings)).toEqual(["ok", "?", "ok", "?", "?", "note"]);

    for (const finding of [findings[1], findings[3], findings[4]]) {
      expect(finding?.text).toContain('add "repository": "<owner>/<name>" to ccgh.json');
      expect(finding?.text).not.toContain("without gh");
    }
  });

  it("cannot tell the pull request setting without admin rights, and says where it is", () => {
    const findings = diagnose({
      cwd: root,
      run: world({ [permission]: new Error("HTTP 403") }),
    });

    expect(findings[4]?.verdict).toBe("?");
    expect(findings[4]?.text).toContain("Settings > Actions > General");
  });

  it("asks for the setting when it is off", () => {
    const findings = diagnose({ cwd: root, run: world({ [permission]: "false" }) });

    expect(findings[4]?.verdict).toBe("fix");
  });

  it("reports a ccgh.json it cannot read rather than guessing around it", async () => {
    await writeFile(join(root, "ccgh.json"), "{ nope", "utf8");

    const findings = diagnose({ cwd: root, run: world() });

    expect(findings[0]?.verdict).toBe("fix");
    expect(findings[0]?.text).toContain("ccgh.json is not valid JSON");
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
