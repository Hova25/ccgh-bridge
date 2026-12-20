import { execFileSync } from "node:child_process";
import { messageOf } from "../errors";
import { DATED_NAME, SLUG } from "../model/schemas";
import { contentDirectory } from "../project";

export type Home = {
  kind: "iteration-branch" | "iteration" | "fix" | "content-only";
  detail: string;
};

const iterationBranch = new RegExp(`^${SLUG}/${DATED_NAME}$`);

const escaped = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const homeOf = ({
  base,
  changed,
  content,
}: {
  base: string;
  changed: string[];
  content: string;
}): Home | null => {
  const prefix = escaped(content);
  const iterationFile = new RegExp(`^${prefix}/(${SLUG})/iterations/(${DATED_NAME})/`);
  const fixFile = new RegExp(`^${prefix}/${SLUG}/fixes/${DATED_NAME}\\.md$`);

  if (iterationBranch.test(base)) return { kind: "iteration-branch", detail: base };

  if (changed.every((file) => file.startsWith(`${content}/`))) {
    return { kind: "content-only", detail: "" };
  }

  const iteration = changed.map((file) => iterationFile.exec(file)).find(Boolean);

  if (iteration) return { kind: "iteration", detail: `${iteration[1]}/${iteration[2]}` };

  const fix = changed.find((file) => fixFile.test(file));

  if (fix) return { kind: "fix", detail: fix.slice(`${content}/`.length) };

  return null;
};

const git = ({ cwd, args }: { cwd: string; args: string[] }): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

// Read here rather than handed in on a command line: a workflow would have to paste the names
// into a shell, where a name holding $(…) runs and a name holding a space splits in two.
// The base is fetched by its full ref so that a branch named like an option stays a branch.
export const changedFiles = ({ cwd, base }: { cwd: string; base: string }): string[] => {
  git({ cwd, args: ["fetch", "--quiet", "--no-tags", "origin", `refs/heads/${base}`] });

  return git({ cwd, args: ["diff", "-z", "--name-only", "FETCH_HEAD...HEAD"] })
    .split("\0")
    .filter(Boolean);
};

export const run = async ({
  argv,
  cwd,
  environment = process.env,
}: {
  argv: string[];
  cwd: string;
  environment?: Record<string, string | undefined>;
}): Promise<number> => {
  const [given, ...listed] = argv;
  const base = given ?? environment.GITHUB_BASE_REF ?? "";

  if (!base) {
    process.stderr.write(
      "require-a-home needs the branch the pull request targets: pass it, or run it on a pull_request event, where GITHUB_BASE_REF names it\n",
    );

    return 2;
  }

  let changed = listed;

  if (changed.length === 0) {
    try {
      changed = changedFiles({ cwd, base });
    } catch (error) {
      const detail = (error as { stderr?: string }).stderr?.trim() || messageOf(error);

      process.stderr.write(`cannot list the changes against ${base} on origin: ${detail}\n`);

      return 2;
    }
  }

  const content = contentDirectory({ from: cwd });
  const home = homeOf({ base, changed, content });

  if (!home) {
    process.stderr.write(
      [
        "This pull request changes code and belongs to nothing.",
        "Code reaching main belongs to an iteration, whose specification and tasks it changes,",
        `or to a fix recorded at ${content}/<domain>/fixes/<yyyy-mm-dd-HHMM>-<slug>.md.`,
        "",
        "Changed:",
        ...changed.map((file) => `  ${file}`),
        "",
      ].join("\n"),
    );

    return 1;
  }

  process.stdout.write(`home: ${home.kind}${home.detail ? ` ${home.detail}` : ""}\n`);

  return 0;
};
