import { existsSync } from "node:fs";
import { readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const missingDirectories = (file: string): string[] => {
  const missing: string[] = [];

  for (let at = dirname(file); !existsSync(at) && dirname(at) !== at; at = dirname(at)) {
    missing.push(at);
  }

  return missing;
};

// The files as they are now, and the way back to them. Only a directory that was missing is
// removed again, and only when nothing else has been put in it.
export const snapshot = async ({ files }: { files: string[] }) => {
  const before = new Map<string, Buffer | null>();

  for (const file of files) before.set(file, existsSync(file) ? await readFile(file) : null);

  const made = [...new Set(files.flatMap(missingDirectories))].sort((a, b) => b.length - a.length);

  return {
    text: (file: string): string | null => before.get(file)?.toString("utf8") ?? null,
    restore: async (): Promise<void> => {
      for (const [file, content] of before) {
        if (content) await writeFile(file, content);
        else await rm(file, { force: true });
      }

      for (const directory of made) await rmdir(directory).catch(() => undefined);
    },
  };
};
