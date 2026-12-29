import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ccgh = fileURLToPath(new URL("..", import.meta.url));

// Linked rather than installed: a host repository runs exactly the versions ccgh's own lockfile
// pins, and a test costs no download.
export const installed = {
  prettier: join(ccgh, "node_modules", "prettier"),
  "@biomejs/biome": join(ccgh, "node_modules", "@biomejs", "biome"),
  secretlint: join(ccgh, "node_modules", "secretlint"),
};

export type Package = keyof typeof installed;

export const linkPackage = async ({ home, name }: { home: string; name: Package }) => {
  const target = join(home, "node_modules", name);

  await mkdir(dirname(target), { recursive: true });
  // A junction needs no privilege on Windows; elsewhere the type is ignored.
  await symlink(installed[name], target, "junction");
};

export const hostRepository = async ({
  files = {},
  install = [],
}: {
  files?: Record<string, string>;
  install?: Package[];
}): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ccgh-host-"));

  await mkdir(join(root, ".git"));

  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), text, "utf8");
  }

  for (const name of install) await linkPackage({ home: root, name });

  return root;
};

// Windows answers for this file what it answers for a program Smart App Control refuses, and
// Biome's own script starts the program this variable names.
export const withRefusedBiome = async <Result>(act: () => Result | Promise<Result>) => {
  const program = join(await mkdtemp(join(tmpdir(), "ccgh-refused-")), "biome.exe");
  const before = process.env.BIOME_BINARY;

  await writeFile(program, "not a program", "utf8");
  process.env.BIOME_BINARY = program;

  try {
    return { program, result: await act() };
  } finally {
    if (before === undefined) delete process.env.BIOME_BINARY;
    else process.env.BIOME_BINARY = before;
  }
};

export type Formatter = Exclude<Package, "secretlint">;

const checks: Record<Formatter, (files: string[]) => string[]> = {
  prettier: (files) => [join(installed.prettier, "bin", "prettier.cjs"), "--check", ...files],
  "@biomejs/biome": (files) => [
    join(installed["@biomejs/biome"], "bin", "biome"),
    "format",
    ...files,
  ],
};

// The formatter's own verdict, asked the way a host's CI asks it. Biome skips the Markdown and
// YAML it does not format, so every file can be passed to both.
export const verdict = ({
  root,
  formatter,
  files,
}: {
  root: string;
  formatter: Formatter;
  files: string[];
}): string => {
  const result = spawnSync(process.execPath, checks[formatter](files), {
    cwd: root,
    encoding: "utf8",
  });

  if (result.status === 0) return "";

  return `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() || `exited with ${result.status}`;
};
