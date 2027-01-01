import { load } from "js-yaml";

// The steps of the `validate` job, read rather than matched as text: the repository's formatter may
// have moved them. Undefined when the workflow cannot be read.
export const validateSteps = ({ workflow }: { workflow: string }): unknown => {
  try {
    const read = load(workflow) as { jobs?: { validate?: { steps?: unknown } } } | undefined;

    return read?.jobs?.validate?.steps;
  } catch {
    return undefined;
  }
};
