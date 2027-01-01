import { type ProjectSettings, projectSettingsFile, whyTracked } from "../claude-settings";
import { nameInCommand } from "../name-in-command";
import { rulesetFile } from "../ruleset";
import type { Start } from "../starting-branch";
import { visible } from "../visible";

export type Secret = { file: string; state: "staged" | "exposed" | "ignored" };
export type Completed = { file: string; added: string[] };

export type Prepared = {
  start: Start;
  secrets: Secret[];
  written: string[];
  completed: Completed[];
  staged: string[];
  others: string[];
  settings: ProjectSettings | null;
  missingRules: string[];
  notice: string | null;
};

const shown = 40;

const list = (files: string[]): string[] => [
  ...files.slice(0, shown).map((file) => `  ${visible(file)}`),
  ...(files.length > shown ? [`  and ${files.length - shown} more, which git status lists`] : []),
];

const section = ({ title, lines }: { title: string; lines: string[] }): string[] =>
  lines.length === 0 ? [] : [title, ...lines, ""];

const stateOf: Record<Secret["state"], string> = {
  staged: "is staged already, and would enter the commit; take it out with git rm --cached",
  exposed: "is not ignored by git; add it to .gitignore",
  ignored: "was not ignored by git; the .gitignore written now ignores it",
};

const holdings = ({ plugins, marketplaces, otherKeys }: ProjectSettings): string[] =>
  [
    { what: "plugins it enables", names: plugins },
    { what: "marketplaces it adds", names: marketplaces },
    { what: "other settings, whose values are not shown", names: otherKeys },
  ]
    .filter(({ names }) => names.length > 0)
    .map(({ what, names }) => `  ${what}: ${names.map(visible).join(", ")}`);

const settingsLines = (settings: ProjectSettings | null): string[] =>
  settings?.enablesCcgh
    ? [
        ...holdings(settings),
        `  It matters: ${whyTracked}.`,
        "  Read it, then stage it yourself:",
        `git add ${projectSettingsFile}`,
      ]
    : [];

const pushSteps = ({ base, remotes }: Start): string[] => {
  const targets = remotes.includes("origin") ? ["origin"] : remotes;
  // Several names in a row are no plain name either, so the choice stays open.
  const remote = nameInCommand({ name: targets.join(" "), placeholder: "remote" });
  const names = targets.map(visible).join(", ");
  const which = targets.length === 1 ? names : `one of ${names}`;

  return [
    remote === targets[0] ? "2. Push it:" : `2. Push it, <remote> being ${which}:`,
    `git push -u ${remote} ${base}`,
    ...(remotes.length > 1
      ? [
          "   There are several remotes, and the commands below act on one repository. Choose it:",
          "gh repo set-default",
        ]
      : []),
  ];
};

const gitHubSteps = (start: Start): string[] => {
  const { base, remotes, elsewhere } = start;

  if (elsewhere) {
    return [
      "",
      `The remote ${remotes.map(visible).join(", ")} is not on GitHub, and ccgh mirrors its work on GitHub only: its workflows run nowhere else.`,
    ];
  }

  return [
    "",
    ...(remotes.length > 0
      ? pushSteps(start)
      : [
          "2. Create the GitHub repository, private, and push. gh has to be signed in: gh auth login",
          "gh repo create --source=. --private --remote=origin --push",
        ]),
    "",
    "3. Let the workflows open pull requests. Their own rights stay read-only:",
    "gh api --method PUT 'repos/{owner}/{repo}/actions/permissions/workflow' -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true",
    "",
    "4. Delete each branch as its pull request merges:",
    "gh repo edit --delete-branch-on-merge",
    "",
    `5. Require validate on ${base}, once it is pushed. Read ${rulesetFile} first:`,
    `gh api --method POST 'repos/{owner}/{repo}/rulesets' --input ${rulesetFile}`,
    "   On a free account this needs GitHub Pro or a public repository. Without it, nothing stops a",
    `   push straight to ${base}, which no check judges.`,
    "",
    "6. Check the result:",
    "ccgh doctor",
  ];
};

// The secrets come first, whatever else there is to say: they are what cannot be taken back.
export const startReport = (prepared: Prepared): string => {
  const { start, secrets, written, completed, staged, others, settings, missingRules, notice } =
    prepared;

  return [
    ...section({
      title: "Look at this first. ccgh never stages these:",
      lines: secrets.map(({ file, state }) => `  ${visible(file)} ${stateOf[state]}`),
    }),
    `Prepared on ${start.base}. Nothing is committed.`,
    "",
    ...section({ title: "Written by ccgh, and staged:", lines: list(written) }),
    ...section({
      title: "Yours, completed by ccgh, and staged whole:",
      lines: completed.flatMap(({ file, added }) => [
        `  ${visible(file)}`,
        ...(added.length === 0 ? ["    nothing to add"] : added.map((line) => `    + ${line}`)),
        ...(file === "CLAUDE.md" ? ["    Read it with:", "git diff --cached -- CLAUDE.md"] : []),
      ]),
    }),
    ...section({ title: "Staged before, so in this commit too:", lines: list(staged) }),
    ...section({
      title: "Here and not staged. Whether they belong to the first commit is yours to decide:",
      lines: list(others),
    }),
    ...section({
      title: `${projectSettingsFile} enables ccgh for this project, and git does not track it:`,
      lines: settingsLines(settings),
    }),
    ...section({
      title: "Your .gitignore is left as it is. Add these lines to it:",
      lines: missingRules.map((rule) => `  ${rule}`),
    }),
    ...(notice ? [`warn  ${notice}`, ""] : []),
    "Next, in this order:",
    "",
    "1. Make the first commit, in a command of its own. In Claude Code, a hook asks you to confirm it:",
    'git commit -m "chore(ccgh): start with ccgh"',
    ...gitHubSteps(start),
    "",
    "Then open the first iteration, the project's skeleton:",
    "/ccgh:open-iteration <domain>/skeleton",
    "",
    ...(notice
      ? [
          "Once its other tasks are written, add the one that chooses the checks:",
          "ccgh scaffold task <domain>/<iteration> configure-the-checks --checks",
          "",
        ]
      : []),
  ].join("\n");
};
