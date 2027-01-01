import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRepository, shortenedCommit } from "../action-reference";
import { claudeCodeFinding } from "../claude-code";
import { projectSettings, projectSettingsFile, whyTracked } from "../claude-settings";
import { judgesCommits } from "../commits-step";
import { baseBranch, type Configuration, configuration, isBranchName } from "../configuration";
import { type Run, shellRun } from "../default-branch";
import { messageOf } from "../errors";
import { formattingOf, spawnPipe } from "../format";
import { gitHookState, type HookState } from "../git-hooks";
import { mergeSettingsFindings } from "../merge-settings";
import { repositoryRoot } from "../project";
import { refusalIn } from "../refused-program";
import {
  callsSetupAction,
  setupAction,
  setupActionFiles,
  trackedSetupAction,
} from "../setup-action";
import { type Toolchain, toolchains } from "../toolchains";
import { uncheckedNotice } from "../unchosen-checks";

export type Finding = { verdict: "ok" | "fix" | "warn" | "?" | "note"; text: string };

const defaultAction = "Hova25/ccgh-bridge@v1";
const settingsPage = "Settings > Actions > General > Workflow permissions";
const setting = '"Allow GitHub Actions to create and approve pull requests"';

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

type HookName = "pre-commit" | "pre-push";
type GitHook = (name: HookName) => HookState;

const moments: Array<{ name: HookName; when: string; left: string }> = [
  {
    name: "pre-commit",
    when: "before a commit",
    left: "CI alone checks commits made outside Claude Code",
  },
  { name: "pre-push", when: "before a push", left: "CI alone checks what is pushed" },
];

// No fix: the git hooks spare a developer a round trip to CI, and CI is the gate.
const gitHooksFinding = (gitHook: GitHook): Finding => {
  const states = moments.map((moment) => ({ ...moment, state: gitHook(moment.name) }));

  if (states.every(({ state }) => state === "active")) {
    return { verdict: "ok", text: "git hooks run before a commit and before a push" };
  }

  const parts = states.flatMap(({ state, when, left }) => {
    if (state === "absent") return [`nothing runs ${when}, so ${left}`];
    if (state === "unknown") return [`cannot tell whether a hook runs ${when}`];
    return [];
  });

  return {
    verdict: states.some(({ state }) => state === "absent") ? "note" : "?",
    text: `git hooks: ${parts.join("; ")}`,
  };
};

// Only a formatter Windows refuses is worth a line: the hooks report any other failure where it
// happens, with the file it happened on.
const refusedFormatters = (root: string): Finding[] => {
  if (process.platform !== "win32") return [];

  const formatting = formattingOf({ repository: root });

  if (formatting.status !== "ready") return [];

  return formatting.formatters.flatMap(({ name, entry }) => {
    const { stderr } = spawnPipe({
      command: process.execPath,
      args: [entry, "--version"],
      cwd: root,
      stdin: "",
    });
    const refusal = refusalIn({ report: stderr });

    return refusal ? [{ verdict: "warn" as const, text: `${name}: ${refusal}` }] : [];
  });
};

const rulesetSetting =
  'Settings > Rules > Rulesets > New ruleset > New branch ruleset: name it; Enforcement Active; target the default branch; Require status checks to pass before merging, add "validate" from GitHub Actions, untick "Require branches to be up to date before merging"; keep Block force pushes and Restrict deletions';
const pendingCost =
  "while the bridge commits with GITHUB_TOKEN, validate stays pending on a pull request whose last commit is the bridge's until someone approves its runs in the Actions tab";
// jq keeps only the names of the required checks, so each answer is a list of strings.
const protectionChecks =
  "[.protection.required_status_checks|(.contexts//[])[],((.checks//[])[]|.context)]";
const rulesetChecks =
  '[.[]|select(.type=="required_status_checks")|(.parameters.required_status_checks//[])[].context]';

const namesIn = (answer: string | null): string[] | null => {
  if (answer === null) return null;

  try {
    const parsed: unknown = JSON.parse(answer);

    return Array.isArray(parsed) && parsed.every((name) => typeof name === "string")
      ? parsed
      : null;
  } catch {
    return null;
  }
};

// GitHub answers this, with a 403, for a private repository whose plan has no rulesets.
const needsAPlan = /Upgrade to GitHub Pro or make this repository public/;

const planRefuses = ({ run, cwd, args }: { run: Run; cwd: string; args: string[] }): boolean => {
  try {
    run({ command: "gh", args, cwd });

    return false;
  } catch (error) {
    return needsAPlan.test(messageOf(error));
  }
};

const requiredCheckFinding = ({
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
  const rules = [
    "api",
    `repos/${repository}/rules/branches/${base}?per_page=100`,
    "--jq",
    rulesetChecks,
  ];
  const answers = [
    ask({
      run,
      cwd,
      args: ["api", `repos/${repository}/branches/${base}`, "--jq", protectionChecks],
    }),
    ask({ run, cwd, args: rules }),
  ].map(namesIn);

  if (answers.some((names) => names?.includes("validate"))) {
    return { verdict: "ok", text: `${base} requires the validate check` };
  }

  if (answers.includes(null) && planRefuses({ run, cwd, args: rules })) {
    return {
      verdict: "note",
      text: `${base} cannot require the validate check: GitHub offers rulesets to this private repository only on a paid plan, such as GitHub Pro, or once it is public; until then nothing stops a push straight to ${base}, or a merge before validate passes`,
    };
  }

  if (answers.includes(null)) {
    return { verdict: "?", text: `required check: cannot read ${base}'s protection and rulesets` };
  }

  // A warning, not a fix: a repository that worked before this check existed keeps exiting 0.
  return {
    verdict: "warn",
    text: `${base} does not require the validate check, so a pull request can merge before it passes; ${rulesetSetting}; ${pendingCost}`,
  };
};

const uncheckedFindings = (settings: Configuration): Finding[] => {
  const notice = uncheckedNotice({ settings });

  return notice ? [{ verdict: "warn", text: notice }] : [];
};

const projectSettingsFindings = ({ run, root }: { run: Run; root: string }): Finding[] => {
  if (!projectSettings({ repository: root })?.enablesCcgh) return [];

  let tracked: string;

  try {
    tracked = run({ command: "git", args: ["ls-files", "--", projectSettingsFile], cwd: root });
  } catch {
    return [{ verdict: "?", text: `${projectSettingsFile}: cannot tell whether git tracks it` }];
  }

  if (tracked.trim() !== "") return [];

  return [
    {
      verdict: "warn",
      text: `${projectSettingsFile} enables ccgh for this project and git does not track it: ${whyTracked}; run git add ${projectSettingsFile}, then commit it`,
    },
  ];
};

// Null when there is no workflow, for which workflowFinding already asks for ccgh init.
const validateWorkflow = ({ root }: { root: string }): string | null => {
  const file = join(root, ".github", "workflows", "ccgh-validate.yml");

  return existsSync(file) ? readFileSync(file, "utf8") : null;
};

const workflowCallsSetup = ({ root }: { root: string }): boolean | null => {
  const workflow = validateWorkflow({ root });

  return workflow === null ? null : callsSetupAction({ workflow });
};

const commitsFindings = ({
  root,
  settings,
}: {
  root: string;
  settings: Configuration;
}): Finding[] => {
  const workflow = validateWorkflow({ root });
  const wanted = settings.commits?.ci === true;

  if (workflow === null || judgesCommits({ workflow }) === wanted) return [];

  return [
    {
      verdict: "fix",
      text: wanted
        ? "ccgh.json sets commits.ci and ccgh-validate.yml does not judge the commits; run ccgh init"
        : "ccgh-validate.yml judges the commits and ccgh.json does not set commits.ci, so none is judged; run ccgh init to drop the step",
    },
  ];
};

// The rule stepping aside is otherwise silent, and the hook may look at something else entirely.
const messageHookFindings = ({
  settings,
  messageHook,
}: {
  settings: Configuration;
  messageHook: () => HookState;
}): Finding[] => {
  const convention = settings.commits?.convention;

  if (convention === "always" || convention === false || messageHook() !== "active") return [];

  return [
    {
      verdict: "note",
      text: 'a commit-msg git hook is active, so Claude\'s hook leaves the messages to it; if it does not check their format, set "commits": { "convention": "always" } in ccgh.json',
    },
  ];
};

const depthOf = (file: string): number => file.split("/").length;

const toolchainFindings = ({
  toolchain,
  tracked,
}: {
  toolchain: Toolchain;
  tracked: (paths: string[]) => string[];
}): Finding[] => {
  const { name, files, fixedBy } = toolchain;
  // git lists them in alphabetical order, which the sort keeps between files as deep as each other.
  const [first, ...others] = tracked(files.map((file) => `:(glob)**/${file}`)).sort(
    (one, other) => depthOf(one) - depthOf(other),
  );

  if (!first || (fixedBy.length > 0 && tracked(fixedBy).length > 0)) return [];

  const found = others.length > 0 ? `${first} and ${others.length} more` : first;
  const remedies = [
    `in ${setupActionFiles[0]}`,
    ...fixedBy.slice(0, 1).map((file) => `with a ${file} at the root of the repository`),
  ].join(", or ");

  return [
    {
      verdict: "note",
      text: `${found}: the checks may need ${name}, which the image of ubuntu-latest may already hold, in a version that changes with the image; fix yours ${remedies}`,
    },
  ];
};

const checkNeedsFindings = ({
  run,
  root,
  settings,
}: {
  run: Run;
  root: string;
  settings: Configuration;
}): Finding[] => {
  if (!settings.check?.length) return [];

  const tracked = (paths: string[]) =>
    run({ command: "git", args: ["ls-files", "-z", "--", ...paths], cwd: root })
      .split("\0")
      .filter(Boolean);

  try {
    const action = trackedSetupAction({ repository: root, run });
    const called = workflowCallsSetup({ root });

    if (action && called === false) {
      return [
        {
          verdict: "fix",
          text: `${action} is there and ccgh-validate.yml does not call it; run ccgh init`,
        },
      ];
    }

    if (action) return [];

    if (called) {
      return [
        {
          verdict: "fix",
          text: `ccgh-validate.yml calls ${setupAction}, which git does not track, so validate fails; git add the action, or run ccgh init to drop the step`,
        },
      ];
    }

    return toolchains.flatMap((toolchain) => toolchainFindings({ toolchain, tracked }));
  } catch {
    return [{ verdict: "?", text: "what the checks need: cannot tell which files git tracks" }];
  }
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

// Read-only by construction: every question is a gh read, a file read or the version of a
// formatter or of Claude Code, and a finding says what to change rather than changing it.
export const diagnose = ({
  cwd,
  run,
  gitHook,
  messageHook,
}: {
  cwd: string;
  run: Run;
  gitHook?: GitHook;
  messageHook?: () => HookState;
}): Finding[] => {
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
  const shortened = shortenedCommit({ action, run, cwd: root });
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
      (shortened
        ? // Without gh nothing tells a shortened commit from a tag named with the same letters.
          { verdict: gh.verdict === "ok" ? "fix" : "?", text: `action ${shortened}` }
        : repository
          ? actionFinding({ run, cwd: root, repository, action })
          : unknown({ subject: `action ${action}`, why })),
    unparsed ??
      (repository
        ? pullRequestFinding({ run, cwd: root, repository })
        : unknown({ subject: "Actions may open pull requests", why })),
    gitHooksFinding(gitHook ?? ((name) => gitHookState({ directory: root, name }))),
    ...refusedFormatters(root),
    unparsed ??
      (base === null
        ? unknown({ subject: "required check", why: "cannot tell while base is refused" })
        : repository
          ? requiredCheckFinding({ run, cwd: root, repository, base })
          : unknown({ subject: "required check", why })),
    claudeCodeFinding({ run, cwd: root }),
    ...uncheckedFindings(settings),
    ...checkNeedsFindings({ run, root, settings }),
    ...commitsFindings({ root, settings }),
    ...messageHookFindings({
      settings,
      messageHook: messageHook ?? (() => gitHookState({ directory: root, name: "commit-msg" })),
    }),
    ...projectSettingsFindings({ run, root }),
    ...(unparsed
      ? [unparsed]
      : repository
        ? mergeSettingsFindings({ run, cwd: root, repository })
        : [unknown({ subject: "merge methods", why })]),
    approvalNote,
  ];
};

export const report = (findings: Finding[]): string =>
  findings.map(({ verdict, text }) => `${verdict.padEnd(6)}${text}\n`).join("");

export const exitCode = ({ findings, strict }: { findings: Finding[]; strict: boolean }): number =>
  findings.some(({ verdict }) => verdict === "fix" || (strict && verdict === "warn")) ? 1 : 0;

export const run = async ({ argv, cwd }: { argv: string[]; cwd: string }): Promise<number> => {
  const findings = diagnose({ cwd, run: shellRun });

  process.stdout.write(report(findings));

  return exitCode({ findings, strict: argv.includes("--strict") });
};
