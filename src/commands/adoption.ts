import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checksTask } from "./checks-task";
import { prefixAt, type Scaffold } from "./scaffold";

export { checkProposal } from "./checks-task";

const template = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../templates/adoption/${name}`, import.meta.url)), "utf8");

// The domain every repository starts with, adopted or begun empty.
export const ccghDomain = (): Scaffold => ({
  file: "ccgh/index.md",
  content: template("index.md"),
});

export const adoptionContent = ({
  now,
  proposal,
  base,
}: {
  now: Date;
  proposal: string[];
  base: string;
}): { reference: string; files: Scaffold[] } => {
  const iteration = `${prefixAt({ now })}-adopt-ccgh`;
  const directory = `ccgh/iterations/${iteration}`;
  const fill = (text: string) =>
    text.replaceAll("__DAY__", now.toISOString().slice(0, 10)).replaceAll("__BASE__", base);

  return {
    reference: `ccgh/${iteration}`,
    files: [
      ccghDomain(),
      { file: `${directory}/brainstorm.md`, content: fill(template("brainstorm.md")) },
      { file: `${directory}/spec.md`, content: fill(template("spec.md")) },
      {
        file: `${directory}/tasks/01-configure-the-checks.md`,
        content: checksTask({ proposal, order: 1, source: "the adoption commit" }),
      },
    ],
  };
};
