import { baseBranch } from "../configuration";
import { messageOf } from "../errors";

export const run = async ({ cwd }: { argv: string[]; cwd: string }): Promise<number> => {
  try {
    process.stdout.write(`${baseBranch({ from: cwd })}\n`);

    return 0;
  } catch (error) {
    process.stderr.write(`${messageOf(error)}\n`);

    return 1;
  }
};
