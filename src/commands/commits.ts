import { execFileSync } from "node:child_process";
import { commitFormat, faultsOf } from "../commit-message";
import { type Configuration, configurationFile, parseConfiguration } from "../configuration-file";
import { messageOf } from "../errors";
import { defaultContent, repositoryRoot } from "../project";

type Commit = { id: string; author: string; message: string };
type Judged =
  | { kind: "judged"; faults: string[] }
  | { kind: "left" }
  | { kind: "unread"; why: string };

const robotAuthor = /\[bot\]@users\.noreply\.github\.com$/;

const gitIn =
  (cwd: string) =>
  (...args: string[]): string =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "pipe"],
    });

type Git = ReturnType<typeof gitIn>;

const listed = (output: string): string[] => output.split("\0").filter(Boolean);

// Merges are left out, and so is a commit without a parent: the first of a repository.
const commitsSince = ({ git, base }: { git: Git; base: string }): Commit[] => {
  git("fetch", "--quiet", "--no-tags", "origin", `refs/heads/${base}`);

  const range = ["--reverse", "--min-parents=1", "--max-parents=1", "FETCH_HEAD..HEAD"];

  return listed(git("log", "-z", "--format=%H%n%ae%n%B", ...range)).map((record) => {
    const [id = "", author = "", ...message] = record.split("\n");

    return { id, author, message: message.join("\n") };
  });
};

const filesOf = ({ git, id }: { git: Git; id: string }): Set<string> => {
  const files = listed(git("ls-tree", "-r", "-z", "--name-only", id));

  // git lists files only, and a domain is a directory.
  return new Set(
    files.flatMap((file) => [
      file,
      ...[...file.matchAll(/\//g)].map(({ index }) => file.slice(0, index)),
    ]),
  );
};

// A commit is judged by what its own tree holds, so that one made before the setting never is.
const judge = ({ git, commit }: { git: Git; commit: Commit }): Judged => {
  const { id, author, message } = commit;
  const files = filesOf({ git, id });
  let settings: Configuration;

  if (!files.has(configurationFile)) return { kind: "left" };

  try {
    settings = parseConfiguration(git("show", `${id}:${configurationFile}`));
  } catch (error) {
    return { kind: "unread", why: messageOf(error) };
  }

  if (settings.commits?.ci !== true || settings.commits.convention === false) {
    return { kind: "left" };
  }
  if (message.startsWith("[bot] ") || robotAuthor.test(author)) return { kind: "left" };

  return {
    kind: "judged",
    faults: faultsOf({
      message,
      content: settings.content?.replace(/^\.\/|\/+$/g, "") ?? defaultContent,
      changed: listed(git("diff-tree", "-r", "-z", "--no-commit-id", "--name-only", id)),
      exists: (file) => files.has(file),
    }),
  };
};

const nameOf = ({ id, message }: Commit): string =>
  `${id.slice(0, 7)} ${JSON.stringify(message.split("\n")[0] ?? "")}`;

export const run = async ({
  argv,
  cwd,
  environment = process.env,
}: {
  argv: string[];
  cwd: string;
  environment?: Record<string, string | undefined>;
}): Promise<number> => {
  const base = argv[0] ?? environment.GITHUB_BASE_REF ?? "";

  if (!base) {
    process.stderr.write(
      "commits needs the branch the pull request targets: pass it, or run it on a pull_request event, where GITHUB_BASE_REF names it\n",
    );

    return 2;
  }

  let judged: Array<{ commit: Commit; result: Judged }>;

  try {
    // From the root, since git lists a tree from the directory it runs in.
    const git = gitIn(repositoryRoot({ from: cwd }));

    judged = commitsSince({ git, base }).map((commit) => ({
      commit,
      result: judge({ git, commit }),
    }));
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr?.trim() || messageOf(error);

    process.stderr.write(`cannot read the commits made since ${base} on origin: ${detail}\n`);

    return 2;
  }

  const refused = judged.flatMap(({ commit, result }) =>
    result.kind === "judged" && result.faults.length > 0
      ? [[nameOf(commit), ...result.faults.map((fault) => `- ${fault}`), ""].join("\n")]
      : [],
  );

  for (const { commit, result } of judged) {
    if (result.kind === "unread") {
      process.stderr.write(`not judged: ${nameOf(commit)}: ${result.why}\n`);
    }
  }

  if (refused.length > 0) {
    process.stderr.write(
      [
        "These commits do not follow the format:",
        "",
        ...refused,
        "The format, where the last line names a record of the content directory:",
        "",
        commitFormat,
        "",
        "Rewrite them on your own branch, then push it again with --force-with-lease.",
        "",
      ].join("\n"),
    );

    return 1;
  }

  const count = judged.filter(({ result }) => result.kind === "judged").length;

  process.stdout.write(`commits: ${count} judged, ${judged.length - count} left alone\n`);

  return 0;
};
