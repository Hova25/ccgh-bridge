---
title: Grant permissions job by job
order: 2
issue: 229
github:
  state: closed
  pr: 236
  merged_at: 2026-12-21T14:46:46Z
  synced_at: 2026-12-21T15:14:48.156Z
---

# Grant permissions job by job

Every workflow `ccgh init` writes declares its token's permissions once, at the top, for its
only job, and this repository's `ccgh-action.yml` declares none, so its token gets the
repository's default. This task denies everything at the top of every workflow,
`permissions: {}`, and declares each job's permissions, no wider than what its command does,
with a test that compares every workflow with the table below. It is a task of its own because
it changes what each token may do, which is reviewed apart from how actions are pinned.

The jobs that run the bridge keep write on `contents`, `issues` and `pull-requests`: each one
may commit, write issues, and open the `bot/ship/<reference>` pull request through
`commitToIterationBranch` in `src/bridge/iteration-branch.ts`, which `bridge push`,
`bridge fixes`, `bridge complete` and `bridge sync` all reach. So the gain is that no job
inherits anything by default, a job added later starts from nothing, and `ccgh-action.yml` drops
from the repository's default to `contents: read`.

| Workflow | Job | Permissions |
| -------- | --- | ----------- |
| `ccgh-validate` | `validate` | `contents: read` |
| `ccgh-push` | `push` | `contents: write`, `issues: write`, `pull-requests: write` |
| `ccgh-fixes` | `fixes` | `contents: write`, `issues: write`, `pull-requests: write` |
| `ccgh-sync` | `sync` | `contents: write`, `issues: write`, `pull-requests: write` |
| `ccgh-reconcile` | `reconcile` | `contents: write`, `issues: write`, `pull-requests: write` |
| `ccgh-pages` | `pages` | `contents: read`, `pages: write`, `id-token: write` |
| `ccgh-action` (this repository) | `by-reference` | `contents: read` |
| `release` (this repository) | `release` | `contents: write` |

**Files**

- Create: `tests/permissions.test.ts`
- Modify: `src/workflows/ccgh-fixes.yml`, `src/workflows/ccgh-push.yml`,
  `src/workflows/ccgh-reconcile.yml`, `src/workflows/ccgh-sync.yml`,
  `src/workflows/ccgh-validate.yml`, `src/workflows/optional/ccgh-pages.yml`
- Modify: `.github/workflows/ccgh-action.yml`, `.github/workflows/release.yml`
- Regenerate: `.github/workflows/ccgh-*.yml`, with `bun bin/ccgh init --from ./`
- Modify: `src/commands/init.test.ts` (the validation template's permissions test)
- Test: `tests/permissions.test.ts`, `src/commands/init.test.ts`

**Interfaces**

- Consumes: the workflows as task 1 left them, every third-party action pinned by commit;
  `tests/pins.test.ts` must stay green, so no `uses:` line changes here.
- Produces: `tests/permissions.test.ts`, which refuses a workflow added to either directory
  without an entry in its table.

- [ ] **Write the failing test**

`tests/permissions.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";

const root = fileURLToPath(new URL("..", import.meta.url));

type Permissions = Record<string, "read" | "write">;
type Workflow = { permissions?: unknown; jobs: Record<string, { permissions?: unknown }> };

const bridge: Permissions = { contents: "write", issues: "write", "pull-requests": "write" };

// The bridge's jobs may each open the bot/ship pull request, through commitToIterationBranch,
// so none of them can drop a scope without changing the bridge itself.
const expected: Record<string, Record<string, Permissions>> = {
  "ccgh-validate.yml": { validate: { contents: "read" } },
  "ccgh-push.yml": { push: bridge },
  "ccgh-fixes.yml": { fixes: bridge },
  "ccgh-sync.yml": { sync: bridge },
  "ccgh-reconcile.yml": { reconcile: bridge },
  "ccgh-pages.yml": { pages: { contents: "read", pages: "write", "id-token": "write" } },
  "ccgh-action.yml": { "by-reference": { contents: "read" } },
  "release.yml": { release: { contents: "write" } },
};

const directories = ["src/workflows", "src/workflows/optional", ".github/workflows"];

const workflows = async (): Promise<{ file: string; name: string }[]> =>
  (
    await Promise.all(
      directories.map(async (directory) =>
        (await readdir(join(root, directory)))
          .filter((name) => name.endsWith(".yml"))
          .map((name) => ({ file: `${directory}/${name}`, name })),
      ),
    )
  ).flat();

describe("every workflow", () => {
  it("has an entry in the table, so that a new one is decided rather than inherited", async () => {
    for (const { file, name } of await workflows()) {
      expect(Object.keys(expected), file).toContain(name);
    }
  });

  it("denies everything at the top and grants each job only what it needs", async () => {
    for (const { file, name } of await workflows()) {
      const workflow = load(await readFile(join(root, file), "utf8")) as Workflow;
      const jobs = expected[name] ?? {};

      expect(workflow.permissions, file).toEqual({});
      expect(Object.keys(workflow.jobs).sort(), file).toEqual(Object.keys(jobs).sort());

      for (const [job, permissions] of Object.entries(jobs)) {
        expect(workflow.jobs[job]?.permissions, `${file}: ${job}`).toEqual(permissions);
      }
    }
  });
});
```

In `src/commands/init.test.ts`, the validation template's test reads the YAML instead of
matching the top block; `load` is already imported there from `js-yaml`:

```ts
  it("reads the repository and writes nothing", async () => {
    const workflow = load(await template()) as {
      permissions: unknown;
      jobs: { validate: { permissions: unknown } };
    };

    expect(workflow.permissions).toEqual({});
    expect(workflow.jobs.validate.permissions).toEqual({ contents: "read" });
  });
```

- [ ] **Run it to verify it fails**

```bash
bun test tests/permissions.test.ts src/commands/init.test.ts
```

Expected: "denies everything at the top" fails on the first workflow read, whose top
`permissions` is not `{}`; "reads the repository and writes nothing" fails the same way. "has
an entry in the table" passes already.

- [ ] **Write the implementation**

In each of the six templates, and in `.github/workflows/release.yml`, the top block becomes

```yaml
permissions: {}
```

and `.github/workflows/ccgh-action.yml` gains that line, followed by a blank line, right before
`jobs:`. Each job then declares its own, right after `runs-on:`. In
`src/workflows/ccgh-push.yml`:

```yaml
jobs:
  push:
    if: "!startsWith(github.event.head_commit.message, '[bot]')"
    runs-on: ubuntu-latest
    permissions:
      contents: write
      issues: write
      pull-requests: write
    steps:
```

In `src/workflows/ccgh-fixes.yml`:

```yaml
jobs:
  fixes:
    if: startsWith(github.head_ref, 'fix/')
    runs-on: ubuntu-latest
    permissions:
      contents: write
      issues: write
      pull-requests: write
    steps:
```

In `src/workflows/ccgh-sync.yml`:

```yaml
jobs:
  sync:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      issues: write
      pull-requests: write
    steps:
```

In `src/workflows/ccgh-reconcile.yml`:

```yaml
jobs:
  reconcile:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      issues: write
      pull-requests: write
    steps:
```

In `src/workflows/ccgh-validate.yml`:

```yaml
jobs:
  validate:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
```

In `src/workflows/optional/ccgh-pages.yml`, keeping `environment:` and what follows as it is:

```yaml
jobs:
  pages:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pages: write
      id-token: write
    environment:
```

In `.github/workflows/ccgh-action.yml`:

```yaml
jobs:
  by-reference:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
```

In `.github/workflows/release.yml`:

```yaml
jobs:
  release:
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
```

Then regenerate the generated workflows and check that only the permissions moved:

```bash
bun bin/ccgh init --from ./
git diff .github/workflows
```

- [ ] **Run the tests to verify they pass**

```bash
bun test tests/permissions.test.ts tests/pins.test.ts src/commands/init.test.ts tests/plugin.test.ts
bun run verify
```

Expected: all pass. On the pull request, `ccgh-action` runs with `contents: read` and passes,
which proves the narrowing; the bridge's workflows keep what they had.

- [ ] **Commit**

```bash
git add tests/permissions.test.ts .github/workflows src/workflows src/commands/init.test.ts
git commit -m "Grant workflow permissions job by job"
```
