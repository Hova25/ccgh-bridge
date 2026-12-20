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

// A developer's global git configuration, a core.hooksPath above all, would change what git
// answers the tests on one machine and not on another.
process.env.GIT_CONFIG_GLOBAL = join(run, "gitconfig");
writeFileSync(process.env.GIT_CONFIG_GLOBAL, "");

afterAll(() => rmSync(run, { recursive: true, force: true, maxRetries: 3 }));
