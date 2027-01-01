import { validateSteps } from "./validate-steps";

// It comes after the template's last step, hence the blank line before it.
export const commitsStep = ({ action }: { action: string }): string =>
  [
    "",
    "      - name: Every commit follows the convention",
    "        if: github.event_name == 'pull_request'",
    `        uses: ${action}`,
    "        with:",
    "          command: commits",
    "",
  ].join("\n");

export const judgesCommits = ({ workflow }: { workflow: string }): boolean => {
  const steps = validateSteps({ workflow });

  return (
    Array.isArray(steps) &&
    steps.some((step: { with?: { command?: unknown } } | null) => step?.with?.command === "commits")
  );
};
