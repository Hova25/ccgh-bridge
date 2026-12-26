#!/usr/bin/env bun
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Dependabot updates .github/workflows and action.yml. This copies what it wrote to the places it
// does not read, and asks nothing of the network: the commits are the ones already reviewed there.

type Use = { reference: string; action: string; pin: string };
export type Change = { action: string; from: string; to: string; files: string[] };
export type Outcome = { problems: string[]; changes: Change[] };

// init.ts holds its steps inside string literals, so a reference ends at a quote as well as at
// a blank, and its comment ends before the closing quote. The boundary keeps words such as
// "refuses:" in a comment out.
const usePattern = /\b(uses:\s*)([^\s"'`]+)([^"'`\r\n]*)/g;

export const pinned = /^[0-9a-f]{40} # v\d+(\.\d+){0,2}$/;

const useOf = ({ reference, comment }: { reference: string; comment: string }): Use => {
  const [action = "", ref = ""] = reference.split("@");

  return { reference, action, pin: `${ref} ${comment.trim()}`.trim() };
};

export const usesIn = (text: string): Use[] =>
  [...text.matchAll(usePattern)].map(([, , reference = "", comment = ""]) =>
    useOf({ reference, comment }),
  );

// The action of this repository follows its own tags, and init writes its reference itself.
const ours = ({ reference, action }: Use): boolean =>
  reference.startsWith("./") || reference === "__ACTION__" || action === "Hova25/ccgh-bridge";

const yamlIn = async ({ root, directory }: { root: string; directory: string }) =>
  (await readdir(join(root, directory)))
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => `${directory}/${name}`);

const readAll = ({ root, files }: { root: string; files: string[] }) =>
  Promise.all(
    files.map(async (file) => ({ file, text: await readFile(join(root, file), "utf8") })),
  );

const pinsIn = (sources: { file: string; text: string }[]) => {
  const pins = new Map<string, string>();
  const problems: string[] = [];

  for (const { file, text } of sources) {
    for (const use of usesIn(text)) {
      if (ours(use)) continue;

      const known = pins.get(use.action);

      if (!pinned.test(use.pin)) {
        problems.push(`${use.action}, in ${file}, is not a full commit with its version beside it`);
      } else if (known !== undefined && known !== use.pin) {
        problems.push(`${use.action} has two pins in .github/workflows: ${known} and ${use.pin}`);
      } else {
        pins.set(use.action, use.pin);
      }
    }
  }

  return { pins, problems };
};

export const copyPins = async ({ root }: { root: string }): Promise<Outcome> => {
  const sources = await yamlIn({ root, directory: ".github/workflows" });
  const { pins, problems } = pinsIn(await readAll({ root, files: sources }));
  const targets = await readAll({
    root,
    files: [
      ...(await yamlIn({ root, directory: "src/workflows" })),
      ...(await yamlIn({ root, directory: "src/workflows/optional" })),
      "src/commands/init.ts",
    ],
  });
  const changes = new Map<string, Change>();

  const written = targets.map(({ file, text }) => ({
    file,
    before: text,
    text: text.replace(usePattern, (whole, key: string, reference: string, comment: string) => {
      const use = useOf({ reference, comment });
      const pin = pins.get(use.action);

      if (ours(use) || use.pin === pin) return whole;

      if (pin === undefined) {
        problems.push(`${use.action}, in ${file}, is in no file of .github/workflows`);
        return whole;
      }

      const id = `${use.action} ${use.pin}`;
      const change = changes.get(id) ?? { action: use.action, from: use.pin, to: pin, files: [] };

      if (!change.files.includes(file)) change.files.push(file);
      changes.set(id, change);

      return `${key}${use.action}@${pin}`;
    }),
  }));

  // Nothing is written until every file has been read and agreed with.
  if (problems.length > 0) return { problems: [...new Set(problems)], changes: [] };

  for (const { file, before, text } of written) {
    if (text !== before) await writeFile(join(root, file), text, "utf8");
  }

  return {
    problems: [],
    changes: [...changes.values()].sort((a, b) => a.action.localeCompare(b.action)),
  };
};

const versionOf = (pin: string): string => pin.split(" # ")[1] ?? "no version";
const majorOf = (pin: string): string => versionOf(pin).split(".")[0] ?? "";
const named = (pin: string): string => `${versionOf(pin)} (${pin.slice(0, 7)})`;

const warningOf = ({ from, to }: Change): string => {
  if (majorOf(from) !== majorOf(to)) return ", MAJOR VERSION";

  return versionOf(from) === versionOf(to) ? ", SAME VERSION, ANOTHER COMMIT" : "";
};

export const report = ({ problems, changes }: Outcome): string => {
  if (problems.length > 0) return ["Nothing was written.", ...problems].join("\n");
  if (changes.length === 0) return "Every pin is already the one of .github/workflows.";

  return changes
    .map((change) => {
      const count = `${change.files.length} file${change.files.length > 1 ? "s" : ""}`;

      return `${change.action}: ${named(change.from)} -> ${named(change.to)}, ${count}${warningOf(change)}`;
    })
    .join("\n");
};

if (import.meta.main) {
  const outcome = await copyPins({ root: fileURLToPath(new URL("..", import.meta.url)) });

  console.log(report(outcome));
  process.exitCode = outcome.problems.length > 0 ? 1 : 0;
}
