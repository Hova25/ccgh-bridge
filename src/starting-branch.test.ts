import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Run, shellRun } from "./default-branch";
import { isEmptyRepository, startingBranch } from "./starting-branch";

let parent = "";
let repository = "";

const git = (args: string[], cwd = repository) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// git is the real one; gh answers what the test says, and an answer that is an Error is thrown.
const withGitHub = (answer: string | Error): Run & { asked: string[] } => {
  const asked: string[] = [];
  const run: Run = (input) => {
    if (input.command !== "gh") return shellRun(input);

    asked.push(input.args.join(" "));

    if (answer instanceof Error) throw answer;

    return answer;
  };

  return Object.assign(run, { asked });
};

const signedOut = new Error("To get started with GitHub CLI, please run:  gh auth login");
const silent = new Error("error connecting to api.github.com");
const gitLab = new Error(
  "unable to expand placeholder in path: none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`",
);

const emptyRemote = async (name = "remote.git") => {
  const remote = join(parent, name);

  await mkdir(remote);
  git(["init", "-q", "--bare", "-b", "main"], remote);

  return remote;
};

const commit = (cwd: string) =>
  git(
    ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"],
    cwd,
  );

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "ccgh-start-"));
  repository = join(parent, "project");
  await mkdir(repository);
  git(["init", "-q", "-b", "main"]);
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe("isEmptyRepository", () => {
  it("is true before the first commit, and false after it", () => {
    expect(isEmptyRepository({ repository, run: shellRun })).toBe(true);

    commit(repository);
    expect(isEmptyRepository({ repository, run: shellRun })).toBe(false);
  });

  it("is false on a branch without a commit when another branch has one", () => {
    commit(repository);
    git(["switch", "-q", "--orphan", "other"]);

    expect(isEmptyRepository({ repository, run: shellRun })).toBe(false);
  });

  it("supposes nothing when git fails", () => {
    const failing: Run = () => {
      throw new Error("not a git repository");
    };

    expect(isEmptyRepository({ repository, run: failing })).toBe(false);
  });
});

describe("startingBranch", () => {
  it("takes the branch git is on when there is no remote, without asking GitHub", () => {
    git(["branch", "-m", "trunk"]);

    const run = withGitHub(signedOut);

    expect(startingBranch({ repository, run })).toEqual({
      base: "trunk",
      remotes: [],
      elsewhere: false,
    });
    expect(run.asked).toEqual([]);
  });

  it("asks GitHub through REST, the one that names the branch of an empty repository", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);

    const run = withGitHub("main");

    expect(startingBranch({ repository, run })).toEqual({
      base: "main",
      remotes: ["origin"],
      elsewhere: false,
    });
    expect(run.asked).toEqual(["api repos/{owner}/{repo} --jq .default_branch"]);
  });

  it("takes the base ccgh.json names over what GitHub would say", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);
    git(["branch", "-m", "develop"]);
    await writeFile(join(repository, "ccgh.json"), '{ "base": "develop" }', "utf8");

    const run = withGitHub("main");

    expect(startingBranch({ repository, run }).base).toBe("develop");
    expect(run.asked).toEqual([]);
  });

  it("refuses when GitHub names another branch, and gives the command that renames this one", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);
    git(["branch", "-m", "master"]);

    expect(() => startingBranch({ repository, run: withGitHub("main") })).toThrow(
      "  git branch -m main",
    );
  });

  it("refuses rather than guesses when a remote exists and gh is signed out, or silent", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);

    for (const answer of [signedOut, silent]) {
      const start = () => startingBranch({ repository, run: withGitHub(answer) });

      expect(start).toThrow(answer.message);
      expect(start).toThrow("gh auth login");
    }
  });

  it("takes the branch git is on when gh says that no remote is on GitHub", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);

    expect(startingBranch({ repository, run: withGitHub(gitLab) })).toEqual({
      base: "main",
      remotes: ["origin"],
      elsewhere: true,
    });
  });

  it("refuses a remote that already has commits, whatever it is called", async () => {
    const remote = await emptyRemote();
    const other = join(parent, "other");

    git(["clone", "-q", remote, other], parent);
    commit(other);
    git(["push", "-q", "origin", "HEAD:main"], other);
    git(["remote", "add", "upstream", remote]);

    const start = () => startingBranch({ repository, run: withGitHub("main") });

    expect(start).toThrow("the remote upstream already has commits");
    expect(start).toThrow("git fetch upstream");
  });

  it("gives no command that the name of a remote could change", () => {
    git(["remote", "add", "o;echo", join(parent, "remote.git")]);

    const run: Run = (input) =>
      input.args[0] === "ls-remote" ? "0123\trefs/heads/main" : shellRun(input);
    const start = () => startingBranch({ repository, run });

    expect(start).toThrow("the remote o;echo already has commits");
    expect(start).toThrow("\n  git fetch <remote>\n");
  });

  it("refuses to choose between several remotes, since gh may answer for another than the one pushed to", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);
    git(["remote", "add", "upstream", await emptyRemote("upstream.git")]);

    const run = withGitHub("main");
    const start = () => startingBranch({ repository, run });

    expect(start).toThrow("several remotes are configured: origin, upstream");
    expect(start).toThrow(
      'Name the branch in ccgh.json, then run ccgh init again: { "base": "<branch>" }',
    );
    expect(run.asked).toEqual([]);
  });

  it("goes on with several remotes once ccgh.json names the base", async () => {
    git(["remote", "add", "alpha", await emptyRemote()]);
    git(["remote", "add", "beta", await emptyRemote("beta.git")]);
    await writeFile(join(repository, "ccgh.json"), '{ "base": "main" }', "utf8");

    expect(startingBranch({ repository, run: withGitHub(silent) })).toEqual({
      base: "main",
      remotes: ["alpha", "beta"],
      elsewhere: false,
    });
  });

  it("refuses a branch whose name cannot stand in a workflow, and says which can", () => {
    git(["branch", "-m", "feat;x"]);

    const start = () => startingBranch({ repository, run: withGitHub("main") });

    expect(start).toThrow("feat;x is not a branch name ccgh can write in a workflow");
    expect(start).toThrow("such as main");
  });

  it("refuses a remote it cannot read", () => {
    git(["remote", "add", "origin", join(parent, "nowhere.git")]);

    expect(() => startingBranch({ repository, run: withGitHub("main") })).toThrow(
      "cannot read the remote origin",
    );
  });

  it("refuses a base that is not a plain branch name, before any question", async () => {
    await writeFile(join(repository, "ccgh.json"), '{ "base": "main; rm -rf ." }', "utf8");

    expect(() => startingBranch({ repository, run: withGitHub("main") })).toThrow(
      "is not a plain branch name",
    );
  });
});
