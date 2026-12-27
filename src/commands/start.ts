import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { projectSettings, projectSettingsFile } from "../claude-settings";
import { configuration } from "../configuration";
import { configurationFile } from "../configuration-file";
import type { Run } from "../default-branch";
import { messageOf } from "../errors";
import { contentDirectory } from "../project";
import { rulesetFile, rulesetText } from "../ruleset";
import { snapshot } from "../snapshot";
import { type Start, startingBranch } from "../starting-branch";
import { uncheckedNotice } from "../unchosen-checks";
import { visible } from "../visible";
import { ccghDomain } from "./adoption";
import { type Completed, type Secret, startReport } from "./start-report";

const ignoreRules = readFileSync(
  fileURLToPath(new URL("../templates/start/gitignore", import.meta.url)),
  "utf8",
).replaceAll("\r\n", "\n");

const readme = ({ repository }: { repository: string }): string =>
  `# ${visible(basename(repository))}\n\nThis project is developed with [ccgh](https://github.com/Hova25/ccgh-bridge).\n`;

const secretPaths = [
  ":(glob)**/.env",
  ":(glob)**/.env.*",
  ":(glob)**/.claude/settings.local.json",
  ":(exclude,glob)**/.env.example",
];

// What each rule of the .gitignore protects, asked of git rather than read in the file: a rule may
// be written in more than one way.
const probes = [
  { rule: ".ccgh/", path: ".ccgh/probe" },
  { rule: ".claude/settings.local.json", path: ".claude/settings.local.json" },
];

const sameText = (a: string, b: string): boolean =>
  a.replaceAll("\r\n", "\n") === b.replaceAll("\r\n", "\n");

const names = (output: string): string[] => output.split("\0").filter(Boolean);

const parsed = (text: string | null): Record<string, unknown> =>
  text === null ? {} : JSON.parse(text);

const addedKeys = ({ before, after }: { before: string | null; after: string }): string[] => {
  const old = parsed(before);

  return Object.entries(parsed(after))
    .filter(([key, value]) => JSON.stringify(old[key]) !== JSON.stringify(value))
    .map(([key, value]) => `"${key}": ${JSON.stringify(value)}`);
};

const blockOf = (text: string): { from: number; to: number; whole: boolean } => {
  const lines = text.trimEnd().split(/\r?\n/);
  const from = lines.findIndex((line) => line.startsWith("<!-- ccgh:begin")) + 1;
  const to = lines.findIndex((line) => line.startsWith("<!-- ccgh:end")) + 1;

  return { from, to, whole: from === 1 && to === lines.length };
};

// `install` is init's own, handed over: it writes the workflows, ccgh.json and the CLAUDE.md block
// of every repository, and answers non-zero when it refuses to touch one.
export const start = async ({
  repository,
  run,
  install,
  workflows,
}: {
  repository: string;
  run: Run;
  install: (input: { base: string }) => Promise<number>;
  workflows: string[];
}): Promise<number> => {
  const git = (...args: string[]) => run({ command: "git", args, cwd: repository });
  const at = (file: string) => join(repository, file);
  let from: Start;

  try {
    from = startingBranch({ repository, run });
  } catch (error) {
    process.stderr.write(`refusing to start: ${messageOf(error)}\n`);

    return 1;
  }

  const secretsNow = (...which: string[]) =>
    names(git("ls-files", "-z", ...which, "--", ...secretPaths));
  const hasReadme = readdirSync(repository).some((name) => /^readme(\.|$)/i.test(name));
  const domain = ccghDomain();
  const starters = [
    { file: ".gitignore", text: ignoreRules, wanted: !existsSync(at(".gitignore")) },
    { file: "README.md", text: readme({ repository }), wanted: !hasReadme },
    {
      file: `${contentDirectory({ from: repository })}/${domain.file}`,
      text: domain.content,
      wanted: true,
    },
  ];
  const shared = [configurationFile, "CLAUDE.md"];
  const installed = workflows.map((name) => `.github/workflows/${name}`);
  const targets = [...shared, ...installed, ...starters.map(({ file }) => file), rulesetFile];
  const index = resolve(repository, git("rev-parse", "--git-path", "index").trim());
  const before = await snapshot({ files: [...targets.map(at), index] });

  try {
    const exposedBefore = secretsNow("--others", "--exclude-standard");

    if ((await install({ base: from.base })) !== 0) {
      throw new Error("writing the workflows or CLAUDE.md was refused");
    }

    for (const { file, text, wanted } of starters) {
      if (!wanted || existsSync(at(file))) continue;

      await mkdir(dirname(at(file)), { recursive: true });
      await writeFile(at(file), text, "utf8");
    }

    await mkdir(dirname(at(rulesetFile)), { recursive: true });
    await writeFile(at(rulesetFile), rulesetText, "utf8");

    const read = (file: string) => readFileSync(at(file), "utf8");
    // What a second run finds as the first one left it is still ccgh's.
    const own = [
      ...installed.filter((file) => existsSync(at(file))),
      ...starters
        .filter(({ file, text }) => existsSync(at(file)) && sameText(read(file), text))
        .map(({ file }) => file),
    ];

    git("--literal-pathspecs", "add", "--", ...shared, ...own);

    const recorded = names(git("ls-files", "-z"));
    const skipped = [...shared, ...own].filter((file) => !recorded.includes(file));

    if (skipped.length > 0) throw new Error(`git did not record ${skipped.join(", ")}`);

    const block = blockOf(read("CLAUDE.md"));
    const written = [...own];
    const completed: Completed[] = [];

    if (before.text(at(configurationFile)) === null) written.unshift(configurationFile);
    else {
      completed.push({
        file: configurationFile,
        added: addedKeys({
          before: before.text(at(configurationFile)),
          after: read(configurationFile),
        }),
      });
    }

    if (block.whole) written.unshift("CLAUDE.md");
    else {
      const same = before.text(at("CLAUDE.md")) === read("CLAUDE.md");

      completed.push({
        file: "CLAUDE.md",
        added: same ? [] : [`the ccgh block, lines ${block.from} to ${block.to}`],
      });
    }

    const stagedSecrets = secretsNow("--cached");
    const exposed = secretsNow("--others", "--exclude-standard");
    const secrets: Secret[] = [
      ...stagedSecrets.map((file) => ({ file, state: "staged" as const })),
      ...exposed.map((file) => ({ file, state: "exposed" as const })),
      ...exposedBefore
        .filter((file) => !exposed.includes(file))
        .map((file) => ({ file, state: "ignored" as const })),
    ];
    const ignored = (path: string): boolean => {
      try {
        git("check-ignore", "-q", "--no-index", "--", path);

        return true;
      } catch {
        return false;
      }
    };
    const others = names(
      git(
        "ls-files",
        "-z",
        "--others",
        "--exclude-standard",
        "--directory",
        "--no-empty-directory",
      ),
    ).filter((file) => file !== ".ccgh/");

    process.stdout.write(
      `\n${startReport({
        start: from,
        secrets,
        written: written.sort(),
        completed,
        staged: recorded.filter((file) => ![...shared, ...own].includes(file)),
        others,
        settings: recorded.includes(projectSettingsFile) ? null : projectSettings({ repository }),
        missingRules: probes.filter(({ path }) => !ignored(path)).map(({ rule }) => rule),
        notice: uncheckedNotice({ settings: configuration({ from: repository }) }),
      })}`,
    );
  } catch (error) {
    await before.restore();
    process.stderr.write(
      `start abandoned, and every file put back as it was: ${messageOf(error)}\n`,
    );

    return 1;
  }

  return 0;
};
