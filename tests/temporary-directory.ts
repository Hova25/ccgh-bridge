import { afterAll } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The tests build their repositories under the temporary directory and leave them there, some
// holding junctions into this checkout's node_modules. Each run gets a directory of its own,
// inherited by every process a test starts, and removes it at the end. rmSync removes a junction
// without entering it, so what the junction points to is never touched.
const run = mkdtempSync(join(tmpdir(), "ccgh-tests-"));

for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = run;

// A git hook exports GIT_DIR, GIT_INDEX_FILE and the like, and the pre-push hook runs this suite:
// inherited, they would turn every scratch repository's git into the repository being pushed.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) delete process.env[name];
}

// Under GitHub Actions `ccgh validate` writes its warning as an annotation, and GitHub would show the
// one about a scratch repository on this repository's own run. Bun read the variable when it
// started, so it still annotates the tests that fail.
delete process.env.GITHUB_ACTIONS;

// A developer's global git configuration, a core.hooksPath above all, would change what git
// answers the tests on one machine and not on another.
process.env.GIT_CONFIG_GLOBAL = join(run, "gitconfig");
writeFileSync(process.env.GIT_CONFIG_GLOBAL, "");

afterAll(() => rmSync(run, { recursive: true, force: true, maxRetries: 3 }));
