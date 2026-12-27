import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { rulesetFile, rulesetText } from "./ruleset";

describe("the ruleset ccgh proposes", () => {
  it("is this content exactly, since a human sends it to GitHub as it is", () => {
    expect(JSON.parse(rulesetText)).toEqual({
      name: "ccgh: require validate",
      target: "branch",
      enforcement: "active",
      // Nobody may go round it, an administrator included.
      bypass_actors: [],
      conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
      rules: [
        { type: "deletion" },
        { type: "non_fast_forward" },
        {
          type: "required_status_checks",
          parameters: {
            strict_required_status_checks_policy: false,
            // 15368 is GitHub Actions: the same name reported by another app does not count.
            required_status_checks: [{ context: "validate", integration_id: 15368 }],
          },
        },
      ],
    });
  });

  // A check nobody reports stays pending for ever, and no pull request could merge again.
  it("requires a check that every pull request reports", () => {
    const template = readFileSync(
      new URL("./workflows/ccgh-validate.yml", import.meta.url),
      "utf8",
    ).replaceAll("__BASE__", "main");
    const workflow = load(template) as {
      on: Record<string, unknown>;
      jobs: Record<string, { name?: string; if?: string }>;
    };
    const required = JSON.parse(rulesetText).rules.flatMap(
      (rule: { parameters?: { required_status_checks: Array<{ context: string }> } }) =>
        rule.parameters?.required_status_checks.map(({ context }) => context) ?? [],
    );
    const reported = Object.entries(workflow.jobs)
      .filter(([, job]) => job.if === undefined)
      .map(([id, { name }]) => name ?? id);

    expect(required).toEqual(["validate"]);
    expect(reported).toContain("validate");
    // Without a filter on branches or paths, so that no pull request is left out.
    expect(workflow.on).toHaveProperty("pull_request", null);
  });

  it("sits apart from the documentation site's cache, where git ignores it", () => {
    expect(rulesetFile).toBe(".ccgh/github/ruleset.json");
  });
});
