---
title: Pin every third party action by commit
order: 1
issue: 228
github:
  state: closed
  pr: 235
  merged_at: 2026-12-21T14:30:22Z
  synced_at: 2026-12-21T15:14:48.159Z
---

# Pin every third party action by commit

Every third-party action ccgh writes or runs is pinned by a moving tag (`actions/checkout@v5`,
`oven-sh/setup-bun@v2`, …), which its owner can move to any commit. GitHub's security hardening
guide asks for a full commit SHA instead. This task pins all seven actions, in the workflow
templates, the install steps `ccgh init` writes, `action.yml` and this repository's own
workflows, adds a test that refuses anything else, and asks Dependabot to propose updates. It
stands alone: no other task of the iteration touches a `uses:` line.

The SHAs were resolved on 2026-12-21 with `gh api repos/<owner>/<repo>/commits/<tag>`; each is
the commit the major tag in use today points to, so nothing that runs changes. Resolve them
again before committing, read-only, and stop if one differs:

```bash
gh api repos/actions/checkout/commits/v5.1.0 --jq .sha
```

| Action | Line written everywhere |
| ------ | ----------------------- |
| `actions/checkout` | `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0` |
| `actions/setup-node` | `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0` |
| `oven-sh/setup-bun` | `oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0` |
| `pnpm/action-setup` | `pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0` |
| `actions/configure-pages` | `actions/configure-pages@983d7736d9b0ae728b81ab479565c72886d7745b # v5.0.0` |
| `actions/upload-pages-artifact` | `actions/upload-pages-artifact@7b1f4a764d45c48632c6b24a0339c27f5614fb0b # v4.0.0` |
| `actions/deploy-pages` | `actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e # v4.0.5` |

`pnpm/action-setup`'s `v4` tag points to `v4.3.0`, one commit behind `v4.4.0`, which runs the
action on Node.js 24 and was reverted on `v4`; the pin keeps what `v4` runs today.

Three `uses:` stay as they are: `./` (this repository reaches its action by path),
`__ACTION__` (the template placeholder `ccgh init` replaces with the `action` of `ccgh.json`),
and `Hova25/ccgh-bridge@main` in `.github/workflows/ccgh-action.yml`, which tests the published
address on purpose.

**Files**

- Create: `tests/pins.test.ts`
- Create: `.github/dependabot.yml`
- Modify: `src/workflows/ccgh-fixes.yml`, `src/workflows/ccgh-push.yml`,
  `src/workflows/ccgh-reconcile.yml`, `src/workflows/ccgh-sync.yml`,
  `src/workflows/ccgh-validate.yml`, `src/workflows/optional/ccgh-pages.yml`
- Modify: `src/commands/init.ts` (`setupNode` and `installSteps`)
- Modify: `src/commands/init.test.ts` (the bun and pnpm install tests)
- Modify: `action.yml`
- Modify: `.github/workflows/ccgh-action.yml`, `.github/workflows/release.yml`
- Regenerate: `.github/workflows/ccgh-*.yml`, with `bun bin/ccgh init --from ./`
- Modify: `README.md` (*Releasing it*)
- Test: `tests/pins.test.ts`, `src/commands/init.test.ts`

**Interfaces**

- Consumes: nothing from earlier tasks.
- Produces: the pinned `uses:` lines above, which tasks 2 and 3 leave untouched, and
  `tests/pins.test.ts`, which every later change to a workflow must keep green.

- [ ] **Write the failing test**

`tests/pins.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";

const root = fileURLToPath(new URL("..", import.meta.url));

type Use = { file: string; action: string; pin: string };

const yamlIn = async (directory: string): Promise<string[]> =>
  (await readdir(join(root, directory)))
    .filter((name) => name.endsWith(".yml"))
    .map((name) => `${directory}/${name}`);

const sources = async (): Promise<string[]> => [
  ...(await yamlIn("src/workflows")),
  ...(await yamlIn("src/workflows/optional")),
  ...(await yamlIn(".github/workflows")),
  "action.yml",
  "src/commands/init.ts",
];

// init.ts holds its steps inside string literals, so a reference ends at a quote as well as at
// a blank, and its comment ends before the closing quote. The boundary keeps words such as
// "refuses:" in a comment out.
const usePattern = /\buses:\s*([^\s"'`]+)([^"'`\n]*)/g;

const notPinned = ({ file, reference }: { file: string; reference: string }): boolean =>
  reference === "./" ||
  reference === "__ACTION__" ||
  (file === ".github/workflows/ccgh-action.yml" && reference === "Hova25/ccgh-bridge@main");

const uses = async (): Promise<Use[]> => {
  const found: Use[] = [];

  for (const file of await sources()) {
    const text = await readFile(join(root, file), "utf8");

    for (const [, reference = "", rest = ""] of text.matchAll(usePattern)) {
      if (notPinned({ file, reference })) continue;

      const [action = "", sha = ""] = reference.split("@");

      found.push({ file, action, pin: `${sha} ${rest.trim()}` });
    }
  }

  return found;
};

describe("third-party actions", () => {
  it("are found, so that the test reads what it means to", async () => {
    const actions = new Set((await uses()).map((use) => use.action));

    expect([...actions].sort()).toEqual([
      "actions/checkout",
      "actions/configure-pages",
      "actions/deploy-pages",
      "actions/setup-node",
      "actions/upload-pages-artifact",
      "oven-sh/setup-bun",
      "pnpm/action-setup",
    ]);
  });

  it("are pinned to a full commit, with their version beside it", async () => {
    for (const { file, action, pin } of await uses()) {
      expect(pin, `${file}: ${action}`).toMatch(/^[0-9a-f]{40} # v\d+(\.\d+){0,2}$/);
    }
  });

  // Dependabot updates .github/workflows and action.yml only; this is what makes its pull
  // request fail until the templates and init.ts carry the same line.
  it("are pinned to the same commit and version everywhere", async () => {
    const pins = new Map<string, Set<string>>();

    for (const { action, pin } of await uses()) {
      pins.set(action, (pins.get(action) ?? new Set()).add(pin));
    }

    for (const [action, seen] of pins) expect([...seen], action).toHaveLength(1);
  });

  it("are kept up to date by Dependabot", async () => {
    const config = load(await readFile(join(root, ".github/dependabot.yml"), "utf8")) as {
      updates: { "package-ecosystem": string; directory: string }[];
    };

    expect(config.updates).toContainEqual(
      expect.objectContaining({ "package-ecosystem": "github-actions", directory: "/" }),
    );
  });
});
```

In `src/commands/init.test.ts`, the two install tests stop naming a tag. Replace

```ts
    expect(written).toContain("uses: oven-sh/setup-bun@v2");
```

with

```ts
    expect(written).toMatch(/uses: oven-sh\/setup-bun@[0-9a-f]{40} # v2/);
```

and

```ts
    expect(written).toContain("uses: pnpm/action-setup@v4");
```

with

```ts
    expect(written).toMatch(/uses: pnpm\/action-setup@[0-9a-f]{40} # v4/);
```

- [ ] **Run it to verify it fails**

```bash
bun test tests/pins.test.ts src/commands/init.test.ts
```

Expected: "are pinned to a full commit" fails on `src/workflows/ccgh-fixes.yml: actions/checkout`
with `v5`; "are kept up to date by Dependabot" fails with ENOENT on `.github/dependabot.yml`;
the two install tests fail on the tag. "are found" passes already.

- [ ] **Write the implementation**

In every template of `src/workflows/` and `src/workflows/optional/`, each

```yaml
      - uses: actions/checkout@v5
```

becomes

```yaml
      - uses: actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0
```

and in `src/workflows/optional/ccgh-pages.yml`:

```yaml
      - uses: actions/configure-pages@983d7736d9b0ae728b81ab479565c72886d7745b # v5.0.0

      - uses: actions/upload-pages-artifact@7b1f4a764d45c48632c6b24a0339c27f5614fb0b # v4.0.0
```

```yaml
        uses: actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e # v4.0.5
```

keeping every `with:` and `id:` around them as it is.

In `src/commands/init.ts`, `setupNode`:

```ts
const setupNode = ({ repository, cache }: { repository: string; cache?: string }): string[] => [
  "      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0",
  "        with:",
  `          ${nodeVersion({ repository })}`,
  ...(cache ? [`          cache: ${cache}`] : []),
];
```

and in `installSteps`, the bun and pnpm lines:

```ts
    return [
      ["      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0"],
      quietInstall("bun install --frozen-lockfile"),
    ];
```

```ts
      [
        "      - uses: pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0",
        ...version,
      ],
```

In `action.yml`:

```yaml
    - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
```

In `.github/workflows/ccgh-action.yml` and `.github/workflows/release.yml`, the checkout line as
in the templates. Then regenerate the rest of `.github/workflows/` from the templates, and check
that only `uses:` lines changed:

```bash
bun bin/ccgh init --from ./
git diff --stat .github/workflows
```

`.github/dependabot.yml`:

```yaml
# Dependabot reads .github/workflows and action.yml, never the templates in src/workflows or
# the install steps in src/commands/init.ts, and its pull request belongs to no fix: it is a
# notice. A fix carries the update everywhere; see "Releasing it" in the README.
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    groups:
      actions:
        patterns:
          - "*"
```

In `README.md`, at the end of *Releasing it*:

```markdown
Every third-party action is pinned to a full commit, with its version in a comment on the same
line, and `tests/pins.test.ts` refuses a tag, a short SHA, or one action pinned two ways.
Dependabot proposes updates each week, but its pull request is a notice, not the change: it
edits only `.github/workflows/` and `action.yml`, so it fails that test, and it belongs to no
iteration or fix, so `validate` refuses it. The update is carried by a fix,
`/ccgh:open-fix bridge/<slug>`, that writes the new line in `src/workflows/`,
`src/commands/init.ts` and `action.yml`, then regenerates the rest with
`bun bin/ccgh init --from ./`; Dependabot closes its own pull request once that fix is merged.
`actions/setup-node` and `pnpm/action-setup` appear only in the npm, pnpm and yarn install
steps of `init.ts`, which this repository's workflows do not use, so Dependabot never proposes
them: they are updated by hand. A consumer receives new pins with a new ccgh, once `ccgh init`
runs again.
```

- [ ] **Run the tests to verify they pass**

```bash
bun test tests/pins.test.ts src/commands/init.test.ts tests/plugin.test.ts tests/action.test.ts
bun run verify
```

Expected: all pass; `bun run verify` ends with no Biome error, no `tsc` error and every test
passing.

- [ ] **Commit**

```bash
git add tests/pins.test.ts .github/dependabot.yml .github/workflows src/workflows src/commands/init.ts src/commands/init.test.ts action.yml README.md
git commit -m "Pin every third-party action by commit"
```
