import { baseBranch } from "../configuration";

export const run = async ({ cwd }: { argv: string[]; cwd: string }): Promise<number> => {
  try {
    process.stdout.write(`${baseBranch({ from: cwd })}\n`);

    return 0;
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);

    return 1;
  }
};
