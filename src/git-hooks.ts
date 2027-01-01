import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export type HookState = "active" | "absent" | "unknown";
type Environment = Record<string, string | undefined>;

// Husky 9 writes this line into every wrapper under .husky/_, wherever `husky <dir>` puts them.
const huskyWrapper = '. "$(dirname "$0")/h"';

const hookPathOf = ({ directory, name }: { directory: string; name: string }): string | null => {
  try {
    const answer = execFileSync("git", ["rev-parse", "--git-path", `hooks/${name}`], {
      cwd: directory,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    return answer ? resolve(directory, answer) : null;
  } catch {
    return null;
  }
};

// Git for Windows runs a hook whatever its mode, and a `.exe` beside it; elsewhere git skips a
// hook the user may not execute.
const runnableHookOf = ({
  path,
  platform,
}: {
  path: string;
  platform: NodeJS.Platform;
}): string | null => {
  if (platform === "win32") {
    return [path, `${path}.exe`].find((candidate) => existsSync(candidate)) ?? null;
  }

  return existsSync(path) && (statSync(path).mode & 0o100) !== 0 ? path : null;
};

const holdsACommand = (text: string): boolean =>
  text.split(/\r?\n/).some((line) => line.trim() !== "" && !line.trim().startsWith("#"));

const mentionsHusky = (path: string): boolean =>
  existsSync(path) && /\bHUSKY\b/.test(readFileSync(path, "utf8"));

const powerShellProfiles = (home: string): string[] =>
  ["PowerShell", "WindowsPowerShell"].flatMap((folder) => {
    const directory = join(home, "Documents", folder);

    return existsSync(directory)
      ? readdirSync(directory)
          .filter((name) => /profile\.ps1$/i.test(name))
          .map((name) => join(directory, name))
      : [];
  });

// The shell that runs `git commit` may export HUSKY from one of these, and the hook that asks
// would not see it in its own environment.
const startUpFiles = (environment: Environment): string[] => {
  const home = environment.HOME ?? environment.USERPROFILE ?? "";
  const configuration = environment.XDG_CONFIG_HOME ?? join(home, ".config");

  return [
    join(configuration, "husky", "init.sh"),
    ...(home
      ? [".bashrc", ".bash_profile", ".profile", ".zshrc"].map((name) => join(home, name))
      : []),
    ...(environment.CLAUDE_ENV_FILE ? [environment.CLAUDE_ENV_FILE] : []),
    ...(home ? powerShellProfiles(home) : []),
  ];
};

const huskyState = ({
  hook,
  name,
  environment,
}: {
  hook: string;
  name: string;
  environment: Environment;
}): HookState => {
  const script = join(dirname(dirname(hook)), name);

  if (!existsSync(script) || !holdsACommand(readFileSync(script, "utf8"))) return "absent";
  if (environment.HUSKY === "0") return "absent";
  if (startUpFiles(environment).some(mentionsHusky)) return "unknown";

  return "active";
};

export const gitHookState = ({
  directory,
  name,
  environment = process.env,
  platform = process.platform,
}: {
  directory: string;
  name: "pre-commit" | "pre-push" | "commit-msg";
  environment?: Environment;
  platform?: NodeJS.Platform;
}): HookState => {
  if (!existsSync(directory)) return "unknown";

  const path = hookPathOf({ directory, name });

  if (!path) return "unknown";

  try {
    const hook = runnableHookOf({ path, platform });

    if (!hook) return "absent";
    if (basename(hook) !== name) return "active";

    return readFileSync(hook, "utf8").includes(huskyWrapper)
      ? huskyState({ hook, name, environment })
      : "active";
  } catch {
    return "unknown";
  }
};
