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
