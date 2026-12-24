import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "./processes";

const plugin = fileURLToPath(new URL("..", import.meta.url));
const ccgh = join(plugin, "bin", "ccgh");

let parent = "";
let repository = "";

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "ccgh-site-"));
  repository = join(parent, "dépôt à lire");

  await mkdir(join(repository, ".git"), { recursive: true });
  await mkdir(join(repository, "notes", "engine", "fixes"), { recursive: true });
  await writeFile(
    join(repository, "ccgh.json"),
    JSON.stringify({
      content: "notes",
      title: "Trial",
      repository: "owner/name",
      site: "https://owner.github.io/name",
    }),
    "utf8",
  );
  await writeFile(
    join(repository, "notes", "engine", "index.md"),
    "---\ntitle: Engine\nsummary: What makes it run.\n---\n\n# Engine\n",
    "utf8",
  );
  await writeFile(
    join(repository, "notes", "engine", "fixes", "2026-01-02-0304-stop-the-leak.md"),
    "---\ntitle: Stop the leak\ndate: 2026-01-02\nissue: 12\npr: null\n---\n\n# Stop the leak\n\nIt leaked.\n",
    "utf8",
  );
});

afterEach(async () => {
  // Windows keeps a file locked for a moment after the process that held it has ended.
  await rm(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();

    server.once("error", reject);
    // Without a host it listens on every network, and Windows asks whoever runs the suite to let
    // Bun through the firewall.
    server.listen(0, "localhost", () => {
      const address = server.address();

      server.close(() =>
        typeof address === "object" && address
          ? resolve(address.port)
          : reject(new Error("no port was given")),
      );
    });
  });

const read = async (url: string): Promise<string | null> => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });

    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
};

const firstAnswer = async ({ url, until }: { url: string; until: number }): Promise<string> => {
  while (Date.now() < until) {
    const page = await read(url);

    if (page !== null) return page;

    await Bun.sleep(250);
  }

  throw new Error(`${url} never answered`);
};

describe("the documentation site, on this system", () => {
  it("is built from a repository whose path has spaces and accents", async () => {
    const child = spawn(["bun", ccgh, "docs", "--build"], { cwd: repository, stderr: "pipe" });
    const [out, error, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code, `${out}${error}`).toBe(0);

    const site = join(repository, ".ccgh", "site");
    const home = await readFile(join(site, "index.html"), "utf8");
    const fix = join(site, "engine", "fixes", "2026-01-02-0304-stop-the-leak", "index.html");

    // Every link carries the path the site is published under, and never a Windows separator.
    expect(home).toContain('href="/name/engine"');
    expect(home).not.toMatch(/href="[^"]*\\/);
    expect(existsSync(fix)).toBe(true);
    expect(await readFile(fix, "utf8")).toContain("https://github.com/owner/name/issues/12");
  }, 120_000);

  // Astro keeps one server for each copy of the plugin. On a developer's machine, stopping the one
  // this test started could stop the one they are reading.
  it.skipIf(!process.env.CI)(
    "is served, then stopped",
    async () => {
      const port = await freePort();
      const child = spawn(["bun", ccgh, "docs", "--port", String(port)], {
        cwd: repository,
        stdout: "ignore",
        stderr: "ignore",
      });

      try {
        const page = await firstAnswer({
          url: `http://localhost:${port}/engine`,
          until: Date.now() + 90_000,
        });

        expect(page).toContain("Engine");
      } finally {
        const stop = spawn(["bun", "x", "astro", "dev", "stop"], { cwd: join(plugin, "site") });

        await stop.exited;
        await child.exited;
      }

      expect(await read(`http://localhost:${port}/`)).toBeNull();
    },
    120_000,
  );
});
