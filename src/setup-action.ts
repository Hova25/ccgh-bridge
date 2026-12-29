import { isDeepStrictEqual } from "node:util";
import { load } from "js-yaml";
import type { Run } from "./default-branch";

export const setupAction = ".github/actions/ccgh-setup";

export const setupActionFiles = [`${setupAction}/action.yml`, `${setupAction}/action.yaml`];

// `./`, though GitHub recommends `$/` for an action of the same repository: GitHub Enterprise Server
// does not know `$/`. The job has already checked the repository out, which `./` asks for.
export const setupStep = [
  "      - name: Set up what the checks need",
  `        uses: ./${setupAction}`,
];

// Asked of git and not of the disk: CI sees only what is committed. It throws when git does not
// answer, which is not the same as answering that there is no action.
export const trackedSetupAction = ({
  repository,
  run,
}: {
  repository: string;
  run: Run;
}): string | undefined =>
  run({ command: "git", args: ["ls-files", "-z", "--", ...setupActionFiles], cwd: repository })
    .split("\0")
    .find(Boolean);

const stepsOf = ({ workflow }: { workflow: string }): unknown => {
  try {
    const read = load(workflow) as { jobs?: { validate?: { steps?: unknown } } } | undefined;

    return read?.jobs?.validate?.steps;
  } catch {
    return undefined;
  }
};

// Compared once read, not as text: the repository's formatter may have moved it.
export const callsSetupAction = ({ workflow }: { workflow: string }): boolean => {
  const [written] = load(setupStep.join("\n")) as unknown[];
  const steps = stepsOf({ workflow });

  return Array.isArray(steps) && steps.some((step) => isDeepStrictEqual(step, written));
};
