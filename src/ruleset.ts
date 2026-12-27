export const rulesetFile = ".ccgh/github/ruleset.json";

// GitHub Actions, as GitHub's API names it at apps/github-actions: another app reporting a check
// of the same name does not count.
const gitHubActions = 15368;

export const ruleset = {
  name: "ccgh: require validate",
  target: "branch",
  enforcement: "active",
  bypass_actors: [],
  conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
  rules: [
    { type: "deletion" },
    { type: "non_fast_forward" },
    {
      type: "required_status_checks",
      parameters: {
        strict_required_status_checks_policy: false,
        required_status_checks: [{ context: "validate", integration_id: gitHubActions }],
      },
    },
  ],
};

export const rulesetText = `${JSON.stringify(ruleset, null, 2)}\n`;
