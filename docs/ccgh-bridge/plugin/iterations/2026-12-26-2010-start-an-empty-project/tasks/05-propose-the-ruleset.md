---
title: Propose the ruleset
order: 5
issue: 331
github:
  state: closed
  pr: 339
  merged_at: 2026-12-27T15:50:55Z
  synced_at: 2026-12-27T21:37:24.279Z
---

# Propose the ruleset

Hold, in one tested place, the ruleset that makes `validate` binding on a project's base branch. Whatever
a human pushes straight to that branch escapes CI, and only a ruleset prevents it. It is a file rather
than flags because `gh api -f` and `-F` cannot build it: they spread the parameters over several rules.
A human reads the file and sends it with `gh api --input`; ccgh never sends it. It is a task of its own so
that its exact content is reviewed for what it allows.

**Files**

- Create: `src/ruleset.ts`
- Test: `src/ruleset.test.ts`

**Interfaces**

- Consumes: nothing.
- Produces, for task 6: `rulesetFile = ".ccgh/github/ruleset.json"`, `ruleset`, and `rulesetText`, the
  text of the file.

- [ ] **Write the failing test**

`src/ruleset.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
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

  it("sits apart from the documentation site's cache, where git ignores it", () => {
    expect(rulesetFile).toBe(".ccgh/github/ruleset.json");
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test src/ruleset.test.ts
```

Expected: it cannot find `./ruleset`.

- [ ] **Write the implementation**

`src/ruleset.ts`:

```ts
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
```

- [ ] **Run the tests to verify they pass**

```bash
bun test src/ruleset.test.ts
```

Then, before pushing:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/ruleset.ts src/ruleset.test.ts
```

```bash
git commit -m "Hold the ruleset that requires validate"
```
