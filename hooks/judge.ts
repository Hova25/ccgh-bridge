import { messageOf } from "../src/errors";
import type { Context, Decide, HookInput } from "./context";
import { decide as checkCommitMessage } from "./rules/check-commit-message";
import { decide as checkStagedFiles } from "./rules/check-staged-files";
import { decide as confirmFirstCommit } from "./rules/confirm-first-commit";
import { decide as enforceIterationIsolation } from "./rules/enforce-iteration-isolation";
import { decide as enforceLanguage } from "./rules/enforce-language";
import { decide as protectGeneratedFrontmatter } from "./rules/protect-generated-frontmatter";
import { decide as protectMainBranch } from "./rules/protect-main-branch";
import { decide as refuseBashWritesToContent } from "./rules/refuse-bash-writes-to-content";
import { decide as refuseFirstCommit } from "./rules/refuse-first-commit";
import { decide as refuseHookBypass } from "./rules/refuse-hook-bypass";
import { decide as requireAHome } from "./rules/require-a-home";
import { decide as requireDecisionNotice } from "./rules/require-decision-notice";

export type Rule = {
  name: string;
  decide: Decide;
  // The work is legitimate and the decision is the human's. Every other rule refuses outright.
  asks?: true;
  // It may take minutes, so it waits until nothing else refuses.
  slow?: true;
};

export type Place = { input: HookInput; context: Context };

export type Verdict =
  | { kind: "allow" }
  | { kind: "ask"; reason: string }
  | { kind: "refuse"; reason: string };

const language: Rule = { name: "enforce-language", decide: enforceLanguage };
const notice: Rule = { name: "require-decision-notice", decide: requireDecisionNotice, asks: true };

const command: Rule[] = [
  { name: "protect-main-branch", decide: protectMainBranch },
  { name: "enforce-iteration-isolation", decide: enforceIterationIsolation },
  { name: "require-a-home", decide: requireAHome },
  { name: "refuse-first-commit", decide: refuseFirstCommit },
  { name: "confirm-first-commit", decide: confirmFirstCommit, asks: true },
  language,
  { name: "refuse-bash-writes-to-content", decide: refuseBashWritesToContent },
  { name: "refuse-hook-bypass", decide: refuseHookBypass },
  { name: "check-commit-message", decide: checkCommitMessage },
  notice,
  { name: "check-staged-files", decide: checkStagedFiles, slow: true },
];

const write: Rule[] = [
  { name: "protect-generated-frontmatter", decide: protectGeneratedFrontmatter },
  language,
  notice,
];

export const rulesOf = new Map<string, Rule[]>([
  ["Bash", command],
  ["PowerShell", command],
  ["Write", write],
  ["Edit", write],
]);

const once = <Answer>(ask: () => Answer): (() => Answer) => {
  let known: { answer: Answer } | undefined;

  return () => {
    known ??= { answer: ask() };

    return known.answer;
  };
};

// Several rules ask git the same question, and each answer costs a process.
export const remembered = (context: Context): Context => ({
  ...context,
  currentBranch: once(context.currentBranch),
  hasCommits: once(context.hasCommits),
  stagedFiles: once(context.stagedFiles),
  content: once(context.content),
  repository: once(context.repository),
  configuration: once(context.configuration),
});

type Answer =
  | { kind: "ask" | "refuse"; reason: string }
  | { kind: "broken"; rule: string; error: string };

const answerOf = ({ rule, places }: { rule: Rule; places: Place[] }): Answer[] => {
  try {
    for (const place of places) {
      const reason = rule.decide(place);

      if (reason) return [{ kind: rule.asks ? "ask" : "refuse", reason }];
    }
  } catch (error) {
    // A hook that fails open is worse than no hook, because it is believed.
    return [{ kind: "broken", rule: rule.name, error: messageOf(error) }];
  }

  return [];
};

// One cause, such as a ccgh.json that cannot be read, breaks every rule in the same words.
const failures = (answers: Answer[]): string[] => {
  const rules = new Map<string, string[]>();

  for (const answer of answers) {
    if (answer.kind !== "broken") continue;

    rules.set(answer.error, [...(rules.get(answer.error) ?? []), answer.rule]);
  }

  return [...rules].map(([error, names]) => `hook failed in ${names.join(", ")}: ${error}`);
};

const reasons = ({ answers, kind }: { answers: Answer[]; kind: "ask" | "refuse" }): string[] =>
  answers.flatMap((answer) => (answer.kind === kind ? [answer.reason] : []));

export const judge = ({ rules, places }: { rules: Rule[]; places: Place[] }): Verdict => {
  const answers = rules.filter(({ slow }) => !slow).flatMap((rule) => answerOf({ rule, places }));

  for (const rule of rules.filter(({ slow }) => slow)) {
    if (answers.every(({ kind }) => kind === "ask")) answers.push(...answerOf({ rule, places }));
  }

  const refusals = [...reasons({ answers, kind: "refuse" }), ...failures(answers)];

  if (refusals.length > 0) return { kind: "refuse", reason: refusals.join("\n\n") };

  const questions = reasons({ answers, kind: "ask" });

  return questions.length > 0 ? { kind: "ask", reason: questions.join("\n\n") } : { kind: "allow" };
};
