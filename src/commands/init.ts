import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { shortenedCommit } from "../action-reference";
import { commitsStep } from "../commits-step";
import { baseBranch, configuration } from "../configuration";
import { detectBase, type Run, shellRun } from "../default-branch";
import { messageOf } from "../errors";
import { hostFormat, indent, indentationOf, type Shape, warnOnStderr } from "../format";
import { packageManagerOf } from "../package-manager";
import { contentDirectory, contentRoot, repositoryRoot } from "../project";
import { setupAction, setupActionFiles, setupStep, trackedSetupAction } from "../setup-action";
import { isEmptyRepository } from "../starting-branch";
import { adoptionContent, checkProposal } from "./adoption";
import { diagnose as examine, report } from "./doctor";
import { start } from "./start";

// Ownership is a line rather than a manifest: a manifest is one more file to go stale, and a
// marker travels with the thing it marks.
const marker = "# written by ccgh init; edits are overwritten";

const templates = fileURLToPath(new URL("../workflows", import.meta.url));

// Beside the five rather than among them, so that "written when a condition holds" is visible
// in the layout instead of hiding in a list inside this command.
const optional = join(templates, "optional");

const defaultAction = "Hova25/ccgh-bridge@v1";

// CLAUDE.md is shared with the repository's own instructions, so ownership is a delimited block
// rather than the whole file: everything outside the markers is never touched.
const begin = "<!-- ccgh:begin — written by ccgh init; edits inside are overwritten -->";
const beginPrefix = "<!-- ccgh:begin";
const end = "<!-- ccgh:end -->";

const instructionsTemplate = fileURLToPath(new URL("../templates/claude-md.md", import.meta.url));

const writeInstructions = async ({
  repository,
  cwd,
  base,
  shape,
}: {
  repository: string;
  cwd: string;
  base: string;
  shape: Shape;
}): Promise<boolean> => {
  const file = join(repository, "CLAUDE.md");
  const content = relative(repository, contentRoot({ from: cwd }))
    .split(sep)
    .join("/");
  const template = await readFile(instructionsTemplate, "utf8");
  const raw = `${begin}\n\n${template
    .replaceAll("__CONTENT__", content)
    .replaceAll("__BASE__", base)
    .trimEnd()}\n\n${end}\n`;
  const existing = existsSync(file) ? await readFile(file, "utf8") : undefined;
  // The block takes the line endings of the file it joins, or the formatter's for a new file, so
  // that the host's check reads the whole file one way.
  const kept = existing === undefined ? undefined : existing.includes("\r\n") ? "\r\n" : "\n";
  const shaped = shape({ file, text: kept === "\r\n" ? raw.replaceAll("\n", "\r\n") : raw });
  const newline = kept ?? (shaped.includes("\r\n") ? "\r\n" : "\n");
  const block = shaped.trimEnd().replace(/\r?\n/g, newline);

  if (existing === undefined) {
    await writeFile(file, `${block}${newline}`, "utf8");
    return true;
  }

  const start = existing.indexOf(beginPrefix);

  if (start === -1) {
    const separator = existing.endsWith("\n") ? newline : `${newline}${newline}`;
    await writeFile(file, `${existing}${separator}${block}${newline}`, "utf8");
    return true;
  }

  const stop = existing.indexOf(end, start);

  // Replacing up to the end of the file would delete whatever the repository wrote after it.
  if (stop === -1) return false;

  const updated = `${existing.slice(0, start)}${block}${existing.slice(stop + end.length)}`;

  if (updated !== existing) await writeFile(file, updated, "utf8");

  return true;
};

const nodeVersion = ({ repository }: { repository: string }): string => {
  const file = [".nvmrc", ".node-version"].find((name) => existsSync(join(repository, name)));

  return file ? `node-version-file: ${file}` : "node-version: lts/*";
};

// Without a cache of ours, setup-node looks for one of its own as soon as package.json names npm,
// and fails when there is no lockfile to key it on.
const setupNode = ({ repository, cache }: { repository: string; cache?: string }): string[] => [
  "      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0",
  "        with:",
  `          ${nodeVersion({ repository })}`,
  cache ? `          cache: ${cache}` : "          package-manager-cache: false",
];

const declaresPackageManager = ({ repository }: { repository: string }): boolean => {
  const manifest = join(repository, "package.json");

  if (!existsSync(manifest)) return false;

  return typeof JSON.parse(readFileSync(manifest, "utf8")).packageManager === "string";
};

// A repository's prepare script may install git hooks through Husky, which CI has no use for;
// HUSKY=0 is inert where Husky is not used.
const quietInstall = (command: string): string[] => [
  `      - run: ${command}`,
  "        env:",
  '          HUSKY: "0"',
];

// The lockfile names the package manager, and installing with any other one either fails on
// the frozen lockfile or resolves different versions than the ones the repository tested.
const installSteps = ({ repository }: { repository: string }): string[][] => {
  const has = (name: string) => existsSync(join(repository, name));
  const manager = packageManagerOf({ repository });

  if (manager === "bun") {
    return [
      ["      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0"],
      quietInstall("bun install --frozen-lockfile"),
    ];
  }

  if (manager === "pnpm") {
    // pnpm/action-setup refuses to guess a version unless package.json declares one.
    const version = declaresPackageManager({ repository })
      ? []
      : ["        with:", "          version: latest"];

    return [
      [
        "      - uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1",
        ...version,
      ],
      setupNode({ repository, cache: "pnpm" }),
      quietInstall("pnpm install --frozen-lockfile"),
    ];
  }

  // Yarn 2 and later is fetched by corepack, and the cache option would ask Yarn 1 for its
  // cache directory before corepack has replaced it. Node stopped shipping corepack with 25;
  // one that is already there is kept, because a current corepack does not support older Nodes.
  if (manager === "yarn" && has(".yarnrc.yml")) {
    return [
      setupNode({ repository }),
      ["      - run: command -v corepack || npm install -g corepack@0.37.0"],
      ["      - run: corepack enable"],
      quietInstall("yarn install --immutable"),
    ];
  }

  if (manager === "yarn") {
    return [
      setupNode({ repository, cache: "yarn" }),
      quietInstall("yarn install --frozen-lockfile"),
    ];
  }

  if (manager === "npm" && (has("package-lock.json") || has("npm-shrinkwrap.json"))) {
    return [setupNode({ repository, cache: "npm" }), quietInstall("npm ci")];
  }

  if (manager === "npm") return [setupNode({ repository }), quietInstall("npm install")];

  return [];
};

// Without the action the step would fail, so it is written only for a repository that has one.
const setupSteps = ({ repository }: { repository: string }): string[][] => {
  let tracked: string | undefined;

  try {
    tracked = trackedSetupAction({ repository, run: shellRun });
  } catch (error) {
    throw new Error(`cannot tell whether git tracks ${setupAction}: ${messageOf(error)}`);
  }

  if (tracked) return [setupStep];

  const untracked = setupActionFiles.find((file) => existsSync(join(repository, file)));

  if (untracked) {
    warnOnStderr(
      `ccgh-validate.yml does not call ${untracked}, which git does not track; run git add ${untracked}, then ccgh init again`,
    );
  }

  return [];
};

// A repository's own checks are its own: the commands come from `check` in ccgh.json, and the
// toolchain they need is inferred from what the repository looks like, or set up by an action of
// its own. This is the one part of the generated workflow that cannot be the same everywhere.
const checkSteps = ({
  commands,
  repository,
}: {
  commands: string[];
  repository: string;
}): string => {
  if (commands.length === 0) return "";

  const steps = [
    ...installSteps({ repository }),
    ...setupSteps({ repository }),
    ...commands.map((command) => [`      - run: ${command}`]),
  ];

  return `${steps.map((lines) => `\n${lines.join("\n")}`).join("\n")}\n`;
};

const workflowNames = async (): Promise<string[]> =>
  [
    ...(await readdir(templates)).filter((name) => name.endsWith(".yml")),
    ...(await readdir(optional)),
  ].sort();

const askedAction = ({ argv }: { argv: string[] }): string | undefined =>
  argv.includes("--from") ? argv[argv.indexOf("--from") + 1] : undefined;

// A ccgh.json that cannot be read is refused further on, in the words of the path that reads it.
const recordedAction = ({ repository }: { repository: string }): string | undefined => {
  try {
    return configuration({ from: repository }).action;
  } catch {
    return undefined;
  }
};

// `adopted` is the base an adoption or a start resolved, the only times init records one: a re-run
// reads the key, and adding it then would change the ccgh.json of every repository adopted before it.
const install = async ({
  argv,
  cwd,
  adopted,
  shape,
}: {
  argv: string[];
  cwd: string;
  adopted?: string;
  shape?: Shape;
}): Promise<number> => {
  const repository = repositoryRoot({ from: cwd });
  const format = shape ?? hostFormat({ repository, warn: warnOnStderr });
  const settings = configuration({ from: cwd });
  let base: string;

  try {
    base = adopted ?? baseBranch({ from: cwd });
  } catch (error) {
    process.stderr.write(`${messageOf(error)}\n`);

    return 1;
  }

  let checks: string;

  // Before anything is written: a step dropped because git did not answer would go unnoticed.
  try {
    checks = checkSteps({ commands: settings.check ?? [], repository });
  } catch (error) {
    process.stderr.write(`refusing to write anything: ${messageOf(error)}\n`);

    return 1;
  }

  const action = askedAction({ argv }) ?? settings.action ?? defaultAction;
  const directory = join(repository, ".github", "workflows");

  await mkdir(directory, { recursive: true });

  const refused: string[] = [];
  const wanted = new Map<string, boolean>([["ccgh-pages.yml", Boolean(settings.site)]]);
  const names = await workflowNames();

  for (const name of names) {
    const source = existsSync(join(templates, name)) ? templates : optional;

    // A repository that has not said where it publishes does not want a workflow that
    // publishes: `ccgh docs --build` refuses without `site`, so the job could only fail.
    if (wanted.get(name) === false) {
      const destination = join(directory, name);

      if (existsSync(destination)) {
        const existing = await readFile(destination, "utf8");

        if (existing.startsWith(marker)) await rm(destination);
      }

      continue;
    }

    const destination = join(directory, name);

    if (existsSync(destination)) {
      const existing = await readFile(destination, "utf8");

      if (!existing.startsWith(marker)) {
        refused.push(name);
        continue;
      }
    }

    let body = (await readFile(join(source, name), "utf8"))
      .replaceAll("__ACTION__", action)
      .replaceAll("__BASE__", base);

    if (name === "ccgh-validate.yml") {
      if (settings.commits?.ci) body += commitsStep({ action });

      body += checks;
    }

    const formatted = format({ file: destination, text: `${marker}\n${body}` });

    // Compared after formatting, so that a second run finds nothing to write.
    if (!existsSync(destination) || (await readFile(destination, "utf8")) !== formatted) {
      await writeFile(destination, formatted, "utf8");
    }
  }

  const file = join(repository, "ccgh.json");
  const existing = existsSync(file) ? await readFile(file, "utf8") : undefined;
  const current = existing === undefined ? {} : JSON.parse(existing);
  const next = {
    ...current,
    action,
    ...(adopted ? { base: adopted } : {}),
    // Written rather than implied, so that a repository reads the setting it runs with.
    language: current.language ?? { refuse: [] },
  };
  const changes =
    current.action !== action ||
    current.language === undefined ||
    (adopted !== undefined && current.base !== adopted);
  // A file exactly as an older `init` wrote it, two spaces and all, carries no choice of the
  // host's: it is reindented once. Any other file with nothing to change is the best evidence of
  // the shape the host wants, and only a formatter that can run may reshape it.
  const legacy = existing === `${JSON.stringify(current, null, 2)}\n`;
  const source =
    changes || legacy
      ? `${JSON.stringify(next, null, indent(indentationOf({ repository })))}\n`
      : (existing as string);
  const reshaped = format({ file, text: source });

  if (reshaped !== existing) await writeFile(file, reshaped, "utf8");

  for (const name of refused) {
    process.stderr.write(`refusing ${name}: it was not written by ccgh init\n`);
  }

  const instructed = await writeInstructions({ repository, cwd, base, shape: format });

  if (!instructed) {
    process.stderr.write(`refusing CLAUDE.md: its ccgh block has no ${end} line\n`);
  }

  const written = names.filter((name) => wanted.get(name) !== false).length - refused.length;

  process.stdout.write(`${written} workflow(s) written, pointing at ${action}\n`);

  if (instructed) process.stdout.write("CLAUDE.md carries the ccgh lifecycle\n");

  return refused.length === 0 && instructed ? 0 : 1;
};

const git = ({ cwd, args }: { cwd: string; args: string[] }): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const succeeds = ({ cwd, args }: { cwd: string; args: string[] }): boolean => {
  try {
    git({ cwd, args });

    return true;
  } catch {
    return false;
  }
};

// Everything checked before anything is written: a refusal leaves the repository untouched.
const adoptionRefusal = ({
  repository,
  branch,
  worktree,
  base,
}: {
  repository: string;
  branch: string;
  worktree: string;
  base: string;
}): string | null => {
  if (!succeeds({ cwd: repository, args: ["rev-parse", "--verify", "HEAD"] })) {
    return `the branch checked out has no commit, and the repository has some; run git switch ${base} first`;
  }

  const current = git({ cwd: repository, args: ["rev-parse", "--abbrev-ref", "HEAD"] });

  if (current !== base) return `the clone is on ${current}; run ccgh init from ${base}`;

  if (git({ cwd: repository, args: ["status", "--porcelain"] }) !== "") {
    return "the clone has changes in progress; commit or remove them first";
  }

  const taken = ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`];

  if (succeeds({ cwd: repository, args: taken })) return `the branch ${branch} already exists`;

  if (existsSync(worktree)) return `${worktree} already exists`;

  return null;
};

// Half an adoption is worse than none: the next run would refuse the names it left behind. Answers
// what could not be removed, so that nothing stays there unsaid.
const undoAdoption = async ({
  repository,
  branch,
  worktree,
  madeParent,
}: {
  repository: string;
  branch: string;
  worktree: string;
  madeParent: boolean;
}): Promise<string[]> => {
  // --force twice, because git refuses to remove a locked worktree with one.
  const remove = ["worktree", "remove", "--force", "--force", worktree];

  if (!succeeds({ cwd: repository, args: remove })) {
    // git gives up on a file it cannot open; once the files are gone it only has to forget them.
    await rm(worktree, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    succeeds({ cwd: repository, args: remove });
  }

  succeeds({ cwd: repository, args: ["branch", "-D", branch] });

  // Fails, as it should, when the directory holds somebody else's worktree.
  if (madeParent) await rmdir(dirname(worktree)).catch(() => undefined);

  const kept = ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`];

  return [
    ...(existsSync(worktree) ? [`the worktree ${worktree}`] : []),
    ...(succeeds({ cwd: repository, args: kept }) ? [`the branch ${branch}`] : []),
  ];
};

// What git for Windows can open without core.longpaths, the closing NUL included.
const windowsPathLimit = 260;

// git and the system say the first about a file; git says the second about its own directory,
// whose limit no setting raises.
const tooLong = /name too long|'\$GIT_DIR' too big/i;

// What a system call takes on the other systems, the closing NUL included. No setting raises it.
const longestPath: Partial<Record<NodeJS.Platform, number>> = { darwin: 1024, linux: 4096 };

// Measured as well as read in what git says: on Linux git cuts its message at 4096 bytes, so a path
// that fills it leaves out the reason.
const cannotFit = ({ worktree, files }: { worktree: string; files: string[] }): boolean => {
  const longest = longestPath[process.platform];

  return (
    longest !== undefined &&
    files.some((file) => Buffer.byteLength(join(worktree, file)) >= longest)
  );
};

// `git add -A` exits 0 when it skips a directory it cannot open or one that is ignored, and the
// adoption would be reported as done without its specification.
const refuseWhatGitSkipped = ({ worktree, files }: { worktree: string; files: string[] }): void => {
  const recorded = new Set(git({ cwd: worktree, args: ["ls-files", "-z"] }).split("\0"));
  const skipped = files.filter((file) => !recorded.has(file));

  if (skipped.length === 0) return;

  const long =
    process.platform === "win32" &&
    skipped.some((file) => join(worktree, file).length >= windowsPathLimit);

  throw new Error(
    `git did not record ${skipped.join(", ")}: ${long ? "filename too long" : "a .gitignore may exclude it"}`,
  );
};

const abandonedBecause = ({
  error,
  worktree,
  files,
}: {
  error: unknown;
  worktree: string;
  files: string[];
}): string => {
  const said = messageOf(error).trimEnd();

  if (!tooLong.test(said) && !cannotFit({ worktree, files })) return said;

  return [
    `the path is too long, under ${worktree}`,
    "Move the clone to a shorter path, nearer the root of the drive, and run ccgh init again.",
    ...(process.platform === "win32" && !said.includes("$GIT_DIR")
      ? ["Or let git open long paths in this clone first: git config core.longpaths true"]
      : []),
    "",
    said,
  ].join("\n");
};

const adoptionMessage = (reference: string): string[] => [
  "chore(ccgh): adopt ccgh",
  "Specifications, decisions and fixes are now recorded with the code, and CI checks them.",
  `Record: ${reference.split("/")[1]}`,
];

// Answers where the result lives as well, since an adoption writes into a worktree of its own.
const adopt = async ({
  argv,
  cwd,
  shell,
}: {
  argv: string[];
  cwd: string;
  shell: Run;
}): Promise<{ code: number; at: string }> => {
  const repository = repositoryRoot({ from: cwd });
  let base: string | null;

  try {
    base =
      configuration({ from: repository }).base === undefined
        ? detectBase({ repository, run: shell })
        : baseBranch({ from: repository });
  } catch (error) {
    process.stderr.write(`refusing to adopt: ${messageOf(error)}\n`);

    return { code: 1, at: cwd };
  }

  // Refused rather than defaulted: main is exactly the guess that breaks the repositories whose
  // branch is something else.
  if (!base) {
    process.stderr.write(
      'refusing to adopt: cannot tell the default branch; add "base": "<branch>" to ccgh.json\n',
    );

    return { code: 1, at: cwd };
  }

  const content = contentDirectory({ from: repository });
  const plan = adoptionContent({
    now: new Date(),
    proposal: checkProposal({ repository }),
    base,
  });
  const branch = plan.reference;
  const worktree = resolve(repository, "..", "worktrees", branch.replace("/", "-"));
  const files = plan.files.map(({ file }) => `${content}/${file}`);
  const refusal = adoptionRefusal({ repository, branch, worktree, base });

  if (refusal) {
    process.stderr.write(`refusing to adopt: ${refusal}\n`);

    return { code: 1, at: cwd };
  }

  let madeParent = false;

  try {
    madeParent = (await mkdir(dirname(worktree), { recursive: true })) !== undefined;
    git({ cwd: repository, args: ["worktree", "add", "-q", worktree, "-b", branch, base] });

    const shape = hostFormat({ repository: worktree, warn: warnOnStderr });

    if ((await install({ argv, cwd: worktree, adopted: base, shape })) !== 0) {
      throw new Error("writing the workflows or CLAUDE.md was refused");
    }

    for (const { file, content: text } of plan.files) {
      const path = join(worktree, content, file);

      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, shape({ file: path, text }), "utf8");
    }

    git({ cwd: worktree, args: ["add", "-A"] });
    refuseWhatGitSkipped({ worktree, files });
    git({
      cwd: worktree,
      args: ["commit", "-q", ...adoptionMessage(branch).flatMap((part) => ["-m", part])],
    });
  } catch (error) {
    const left = await undoAdoption({ repository, branch, worktree, madeParent });

    process.stderr.write(`adoption abandoned: ${abandonedBecause({ error, worktree, files })}\n`);

    if (left.length > 0) {
      process.stderr.write(`could not remove ${left.join(" and ")}; remove it by hand\n`);
    }

    return { code: 1, at: cwd };
  }

  process.stdout.write(
    [
      `adopted on ${branch}, in ${worktree}`,
      "",
      "Next:",
      `/ccgh:validate-iteration ${branch}`,
      "",
    ].join("\n"),
  );

  return { code: 0, at: worktree };
};

const doctorReport = ({ cwd }: { cwd: string }): string => report(examine({ cwd, run: shellRun }));

// A repository with no content has not adopted ccgh yet: adopting it is a branch of its own,
// not files left on the base branch. The report that follows informs and never refuses: several
// checks need rights or a network the adopter may not have yet.
export const run = async ({
  argv,
  cwd,
  diagnose = doctorReport,
  shell = shellRun,
}: {
  argv: string[];
  cwd: string;
  diagnose?: (input: { cwd: string }) => string;
  shell?: Run;
}): Promise<number> => {
  const repository = repositoryRoot({ from: cwd });
  const refusal = shortenedCommit({
    action: askedAction({ argv }) ?? recordedAction({ repository }) ?? defaultAction,
    run: shell,
    cwd: repository,
  });

  if (refusal) {
    process.stderr.write(`refusing to write anything: ${refusal}\n`);

    return 1;
  }

  // Before the content directory is looked for: a second run, before the first commit, finds the one
  // the first run wrote. The doctor waits for the push: GitHub knows nothing of this project yet.
  if (isEmptyRepository({ repository, run: shell })) {
    return start({
      repository,
      run: shell,
      install: ({ base }) => install({ argv, cwd: repository, adopted: base }),
      workflows: await workflowNames(),
    });
  }

  const { code, at } = existsSync(contentRoot({ from: cwd }))
    ? { code: await install({ argv, cwd }), at: cwd }
    : await adopt({ argv, cwd, shell });

  if (code === 0 && !argv.includes("--no-doctor")) {
    process.stdout.write(`\nDoctor:\n${diagnose({ cwd: at })}`);
  }

  return code;
};
