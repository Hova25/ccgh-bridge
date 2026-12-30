import { answerOf, type Run } from "./default-branch";

// Both end up inside a GitHub API path, so anything that is not plainly owner/name is refused
// before a request is built from it.
const segment = /^[A-Za-z0-9_.-]+$/;

export const isRepository = (name: string): boolean => {
  const [owner = "", repo = "", ...rest] = name.split("/");

  return rest.length === 0 && segment.test(owner) && segment.test(repo) && !/^\.+$/.test(repo);
};

// GitHub Actions refuses the start of a commit where git and the API of GitHub accept it. A tag or
// a branch can be named with the same letters, a date for one, so GitHub is asked before the
// reference is judged; when it cannot answer, the shape alone decides.
export const shortenedCommit = ({
  action,
  run,
  cwd,
}: {
  action: string;
  run: Run;
  cwd: string;
}): string | null => {
  const [, path = "", ref = ""] = action.match(/^([^@]+)@([0-9a-f]{7,39})$/i) ?? [];

  if (!isRepository(path)) return null;

  const ask = ({ question, field }: { question: string; field: string }): string =>
    answerOf({
      run,
      input: { command: "gh", args: ["api", `repos/${path}/${question}`, "--jq", field], cwd },
    });
  const isNamed = ["tags", "heads"].some(
    (kind) => ask({ question: `git/ref/${kind}/${ref}`, field: ".ref" }) !== "",
  );

  if (isNamed) return null;

  const commit = ask({ question: `commits/${ref}`, field: ".sha" });

  return commit
    ? `${action} names a shortened commit, which GitHub Actions refuses; run ccgh init --from ${path}@${commit}`
    : `${action} looks like a shortened commit, which GitHub Actions refuses; run ccgh init --from ${path}@<its 40 characters>`;
};
