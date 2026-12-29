import type { Finding } from "./commands/doctor";
import { answerOf, type Run } from "./default-branch";

const question =
  "{squash:.allow_squash_merge,rebase:.allow_rebase_merge,merge:.allow_merge_commit,deleted:.delete_branch_on_merge}";

const settingsIn = (answer: string): Record<string, unknown> | null => {
  try {
    const parsed: unknown = JSON.parse(answer);

    return typeof parsed === "object" && parsed !== null && "squash" in parsed
      ? { ...parsed }
      : null;
  } catch {
    return null;
  }
};

const methodFindings = ({
  repository,
  settings: { squash, rebase, merge },
}: {
  repository: string;
  settings: Record<string, unknown>;
}): Finding[] => {
  // GitHub answers null, not an error, to whoever may read the repository but not write to it.
  if (![squash, rebase, merge].every((allowed) => typeof allowed === "boolean")) {
    return [
      {
        verdict: "?",
        text: `merge methods: GitHub shows them only with write access to ${repository}, which this gh sign-in does not have; ask someone who has it to run ccgh doctor`,
      },
    ];
  }

  const rewriting = [...(squash ? ["squash"] : []), ...(rebase ? ["rebase"] : [])];
  // Merge commits come first, so that whoever follows the lines in order always keeps a way to merge.
  const findings: Finding[] = [
    ...(merge
      ? []
      : [
          {
            verdict: "warn" as const,
            text: `${repository} refuses merge commits, the only way ccgh merges a pull request; run gh repo edit ${repository} --enable-merge-commit`,
          },
        ]),
    ...(rewriting.length === 0
      ? []
      : [
          {
            verdict: "warn" as const,
            text: `pull requests of ${repository} can merge by ${rewriting.join(" or ")}, which rewrites their commits and forces every branch stacked on them to be rebased; run gh repo edit ${repository} --enable-squash-merge=false --enable-rebase-merge=false`,
          },
        ]),
  ];

  return findings.length > 0
    ? findings
    : [
        {
          verdict: "ok",
          text: `pull requests of ${repository} can merge only with a merge commit`,
        },
      ];
};

export const mergeSettingsFindings = ({
  run,
  cwd,
  repository,
}: {
  run: Run;
  cwd: string;
  repository: string;
}): Finding[] => {
  const settings = settingsIn(
    answerOf({
      run,
      input: { command: "gh", args: ["api", `repos/${repository}`, "--jq", question], cwd },
    }),
  );

  if (settings === null) {
    return [
      { verdict: "?", text: `merge methods: gh could not read the settings of ${repository}` },
    ];
  }

  return [
    ...methodFindings({ repository, settings }),
    // Only the answer false is worth a line: the merge methods already say when nothing is shown.
    ...(settings.deleted === false
      ? [
          {
            verdict: "note" as const,
            text: "GitHub keeps the branches of merged pull requests; gh repo edit --delete-branch-on-merge deletes each one as it merges",
          },
        ]
      : []),
  ];
};
