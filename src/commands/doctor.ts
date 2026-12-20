import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { baseBranch, type Configuration, configuration, isBranchName } from "../configuration";
import { type Run, shellRun } from "../default-branch";
import { messageOf } from "../errors";
import { repositoryRoot } from "../project";

export type Finding = { verdict: "ok" | "fix" | "?" | "note"; text: string };

const defaultAction = "Hova25/ccgh-bridge@v1";
const settingsPage = "Settings > Actions > General > Workflow permissions";

// Both end up inside a GitHub API path, so anything that is not plainly owner/name is refused
// before a request is built from it.
const segment = /^[A-Za-z0-9_.-]+$/;
const isRepository = (name: string): boolean => {
  const [owner = "", repo = "", ...rest] = name.split("/");

  return rest.length === 0 && segment.test(owner) && segment.test(repo) && !/^\.+$/.test(repo);
};

const ask = ({ run, cwd, args }: { run: Run; cwd: string; args: string[] }): string | null => {
  try {
    return run({ command: "gh", args, cwd }).trim();
  } catch {
    return null;
  }
};

export const ghFinding = ({ run, cwd }: { run: Run; cwd: string }): Finding => {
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
  const github = ask({
    run,
    cwd,
    args: ["api", `repos/${repository}`, "--jq", ".default_branch"],
  });

  if (!github) {
    return { verdict: "?", text: `base: cannot ask GitHub for ${repository}'s default branch` };
  }

  if (github === base) return { verdict: "ok", text: `base is ${base}, as on GitHub` };

  return {
    verdict: "fix",
    text: `base: ccgh.json says ${base}, GitHub says ${github}; set "base": "${github}" and run ccgh init`,
  };
};

const workflowFinding = ({ root, base }: { root: string; base: string }): Finding => {
  const file = join(root, ".github", "workflows", "ccgh-validate.yml");

  if (!existsSync(file)) {
    return { verdict: "?", text: "workflows: none written yet; run ccgh init" };
  }

  const trigger = readFileSync(file, "utf8")
    .match(/branches: \[([^\]]+)\]/)?.[1]
    ?.trim();

  if (!trigger) return { verdict: "?", text: "workflows: ccgh-validate.yml names no branch" };

  if (trigger === base) return { verdict: "ok", text: `workflows trigger on ${base}` };

  return {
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
  if (action.startsWith("./")) {
    return { verdict: "ok", text: `action ${action} is this repository's own` };
  }

  const [, path = "", ref = ""] = action.match(/^([^@]+)@(.+)$/) ?? [];

  if (!isRepository(path) || !isBranchName(ref)) {
    return { verdict: "fix", text: `action ${action} is not owner/repo@ref` };
  }

  const visibility = ask({ run, cwd, args: ["api", `repos/${path}`, "--jq", ".visibility"] });

  if (visibility === null) {
    return { verdict: "fix", text: `action ${action}: ${path} cannot be reached` };
  }

  const exists = ask({ run, cwd, args: ["api", `repos/${path}/commits/${ref}`, "--jq", ".sha"] });

  if (exists === null) {
    return { verdict: "fix", text: `action ${action}: ${ref} does not exist in ${path}` };
  }

  // uses: reaches a private repository only from inside it.
  if (visibility !== "public" && path !== repository) {
    return {
      verdict: "fix",
      text: `action ${action}: ${path} is ${visibility}; uses: needs it public`,
    };
  }

  return { verdict: "ok", text: `action ${action} is reachable` };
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

  if (allowed === "false") {
    return {
      verdict: "fix",
      text: `Actions may not open pull requests, which the bridge does at the end of an iteration; allow it in ${settingsPage}`,
    };
  }

  // The API answers only to admins, so most people running this land here.
  return {
    verdict: "?",
    text: `Actions may open pull requests: cannot tell without admin rights; see ${settingsPage}`,
  };
};

const approvalNote: Finding = {
  verdict: "note",
  text: "the bridge writes with GITHUB_TOKEN, so its commits start no run of their own; on a branch whose pull request is open, that pull request's runs for them wait for approval, which anyone with write access gives from the Actions tab",
};

const unknown = ({ subject, why }: { subject: string; why: string }): Finding => ({
  verdict: "?",
  text: `${subject}: ${why}`,
});

const repositoryOf = ({
  settings,
  run,
  cwd,
}: {
  settings: Configuration;
  run: Run;
  cwd: string;
}): string | null =>
  settings.repository ??
  ask({ run, cwd, args: ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"] });

// Read-only by construction: every question is a gh read or a file read, and a finding says what
// to change rather than changing it.
export const diagnose = ({ cwd, run }: { cwd: string; run: Run }): Finding[] => {
  const root = repositoryRoot({ from: cwd });
  let settings: Configuration;

  try {
    settings = configuration({ from: cwd });
  } catch (error) {
    return [{ verdict: "fix", text: messageOf(error) }, approvalNote];
  }

  let base: string | null;
  let baseProblem: Finding | null = null;

  try {
    base = baseBranch({ from: cwd });
  } catch (error) {
    base = null;
    baseProblem = { verdict: "fix", text: messageOf(error) };
  }

  const action = settings.action ?? defaultAction;
  const gh = ghFinding({ run, cwd: root });
  const named = gh.verdict === "ok" ? repositoryOf({ settings, run, cwd: root }) : null;
  const repository = named !== null && isRepository(named) ? named : null;
  // Without gh nothing on GitHub can be asked; with it, a clone whose remote is not on GitHub
  // still leaves the repository unknown, and only ccgh.json can name it then.
  const why =
    gh.verdict === "ok"
      ? 'cannot tell which GitHub repository this is; add "repository": "<owner>/<name>" to ccgh.json'
      : "cannot tell without gh";
  const unparsed: Finding | null =
    named !== null && repository === null
      ? { verdict: "fix", text: `repository ${named} is not owner/name` }
      : null;

  return [
    gh,
    baseProblem ??
      unparsed ??
      (repository && base
        ? baseFinding({ run, cwd: root, repository, base })
        : unknown({ subject: "base", why })),
    base
      ? workflowFinding({ root, base })
      : unknown({ subject: "workflows", why: "cannot tell while base is refused" }),
    unparsed ??
      (repository
        ? actionFinding({ run, cwd: root, repository, action })
        : unknown({ subject: `action ${action}`, why })),
    unparsed ??
      (repository
        ? pullRequestFinding({ run, cwd: root, repository })
        : unknown({ subject: "Actions may open pull requests", why })),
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
