import { existsSync } from "node:fs";
import { join } from "node:path";
import { visible } from "../visible";
import { iterationReference } from "./schemas";

export const iterationDirectory = (reference: string): string => {
  if (!iterationReference.safeParse(reference).success) {
    throw new Error(`expected <domain>/<yyyy-mm-dd-HHMM>-<slug>, got ${visible(reference)}`);
  }

  const [domain, iteration] = reference.split("/");

  return `${domain}/iterations/${iteration}`;
};

export const existingIteration = ({
  root,
  reference,
}: {
  root: string;
  reference: string;
}): string => {
  const directory = iterationDirectory(reference);
  const [domain = ""] = reference.split("/");

  if (!existsSync(join(root, domain))) throw new Error(`domain ${domain} does not exist`);

  if (!existsSync(join(root, directory, "spec.md"))) {
    throw new Error(`${reference} does not exist: ${directory}/spec.md is missing`);
  }

  return directory;
};
