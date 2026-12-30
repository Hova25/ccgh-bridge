import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { load } from "js-yaml";
import { configuration } from "./configuration";
import { messageOf } from "./errors";
import { parseFrontMatter } from "./model/front-matter";
import { refusalIn } from "./refused-program";

export type Indentation = { style: "tab" } | { style: "space"; width: number };

// `home` is the directory whose node_modules holds the formatter.
export type Formatter = { name: "prettier" | "biome"; entry: string; home: string };

export type Formatting =
  | { status: "off" }
  | { status: "invalid"; reason: string }
  | { status: "none" }
  | { status: "missing"; names: string[] }
  | { status: "ready"; formatters: Formatter[] };

export type Formatted =
  | { status: "formatted"; text: string; by: string[] }
  | { status: "failed"; reason: string };

export type Pipe = (input: { command: string; args: string[]; cwd: string; stdin: string }) => {
  status: number | null;
  stdout: string;
  stderr: string;
};

const biomeFiles = ["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"];

const prettierFiles = [
  ".prettierrc",
  ...["json", "json5", "yaml", "yml", "toml", "js", "cjs", "mjs", "ts", "cts", "mts"].map(
    (extension) => `.prettierrc.${extension}`,
  ),
  ...["js", "cjs", "mjs", "ts", "cts", "mts"].map((extension) => `prettier.config.${extension}`),
];

const packages = { prettier: "prettier", biome: "@biomejs/biome" } as const;

const textOf = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, "utf8") : null;

const attempt = <T>(read: () => T): T | undefined => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

const manifestOf = ({ repository }: { repository: string }): Record<string, unknown> => {
  const text = textOf(join(repository, "package.json"));

  return (text === null ? undefined : attempt(() => JSON.parse(text))) ?? {};
};

const lintStagedFiles = [
  ".lintstagedrc",
  ...["json", "yaml", "yml", "js", "cjs", "mjs", "ts", "cts", "mts"].map(
    (extension) => `.lintstagedrc.${extension}`,
  ),
  ...["js", "cjs", "mjs", "ts", "cts", "mts"].map((extension) => `lint-staged.config.${extension}`),
];

// What the repository runs: its package scripts, its lint-staged commands and its Husky hooks,
// read as text, since a command is recognised by its name wherever it appears in them.
const commandsOf = ({ repository }: { repository: string }): string[] => {
  const manifest = manifestOf({ repository });
  const scripts = Object.values((manifest.scripts as Record<string, unknown> | undefined) ?? {});
  const husky = join(repository, ".husky");
  const hooks = existsSync(husky)
    ? readdirSync(husky, { withFileTypes: true })
        .filter((item) => item.isFile())
        .map((item) => textOf(join(husky, item.name)))
    : [];

  return [
    ...scripts.filter((script): script is string => typeof script === "string"),
    ...(manifest["lint-staged"] === undefined ? [] : [JSON.stringify(manifest["lint-staged"])]),
    ...lintStagedFiles.map((name) => textOf(join(repository, name))),
    ...hooks,
  ].filter((text): text is string => text !== null);
};

// The name standing alone, as a shell or a package runner reads it: `eslint-plugin-prettier` and
// `prettier-plugin-astro` do not run Prettier, `npx @biomejs/biome check` runs Biome.
const calls = ({ repository, command }: { repository: string; command: string }): boolean => {
  const pattern = new RegExp(`(?:^|[\\s"'\`;&|(/])${command}(?=$|[\\s"'\`;&|)])`, "m");

  return commandsOf({ repository }).some((text) => pattern.test(text));
};

const biomeConfiguration = ({ repository }: { repository: string }): string | undefined =>
  biomeFiles.find((name) => existsSync(join(repository, name)));

const prettierConfigured = ({ repository }: { repository: string }): boolean =>
  prettierFiles.some((name) => existsSync(join(repository, name))) ||
  "prettier" in manifestOf({ repository }) ||
  calls({ repository, command: "prettier" });

const biomeConfigured = ({ repository }: { repository: string }): boolean =>
  biomeConfiguration({ repository }) !== undefined || calls({ repository, command: "biome" });

const asIndentation = ({
  tabs,
  width,
}: {
  tabs: boolean | undefined;
  width: unknown;
}): Indentation | undefined => {
  if (tabs === true) return { style: "tab" };

  const size = Number.isInteger(width) && (width as number) > 0 ? (width as number) : undefined;

  if (tabs === false) return { style: "space", width: size ?? 2 };

  return size === undefined ? undefined : { style: "space", width: size };
};

const fromBiome = ({ repository }: { repository: string }): Indentation | undefined => {
  const name = biomeConfiguration({ repository });
  const text = name ? textOf(join(repository, name)) : null;
  const settings = text === null ? undefined : attempt(() => Bun.JSONC.parse(text));
  const read = (scope: unknown): Indentation | undefined => {
    const formatter = (scope as { formatter?: { indentStyle?: unknown; indentWidth?: unknown } })
      ?.formatter;

    if (!formatter) return undefined;

    const style = formatter.indentStyle;

    return asIndentation({
      tabs: style === "tab" ? true : style === "space" ? false : undefined,
      width: formatter.indentWidth,
    });
  };

  return read((settings as { json?: unknown } | undefined)?.json) ?? read(settings);
};

// A JavaScript or TypeScript configuration can only be read by running it, which ccgh will not do
// to decide an indentation.
const prettierData = ({ repository }: { repository: string }): unknown => {
  const parsers: Array<[string, (text: string) => unknown]> = [
    [".prettierrc", (text) => load(text)],
    [".prettierrc.json", (text) => JSON.parse(text)],
    [".prettierrc.json5", (text) => Bun.JSON5.parse(text)],
    [".prettierrc.yaml", (text) => load(text)],
    [".prettierrc.yml", (text) => load(text)],
    [".prettierrc.toml", (text) => Bun.TOML.parse(text)],
  ];

  for (const [name, parse] of parsers) {
    const text = textOf(join(repository, name));

    if (text !== null) return attempt(() => parse(text));
  }

  return manifestOf({ repository }).prettier;
};

const fromPrettier = ({ repository }: { repository: string }): Indentation | undefined => {
  const settings = prettierData({ repository }) as { useTabs?: unknown; tabWidth?: unknown };

  if (!settings || typeof settings !== "object") return undefined;

  return asIndentation({
    tabs: typeof settings.useTabs === "boolean" ? settings.useTabs : undefined,
    width: settings.tabWidth,
  });
};

const coversConfiguration = (glob: string): boolean => {
  const choices = /^\{(.*)\}$/.exec(glob)?.[1]?.split(",") ?? [glob];

  return choices.some((choice) => ["*", "*.json", "ccgh.json"].includes(choice.trim()));
};

const fromEditorconfig = ({ repository }: { repository: string }): Indentation | undefined => {
  const text = textOf(join(repository, ".editorconfig"));

  if (text === null) return undefined;

  let applies = false;
  let style: string | undefined;
  let size: string | undefined;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const section = /^\[(.*)\]$/.exec(line);

    if (section) {
      applies = coversConfiguration(section[1] as string);
      continue;
    }

    const pair = /^([\w-]+)\s*=\s*(.*?)\s*$/.exec(line);

    if (!applies || !pair) continue;

    if (pair[1] === "indent_style") style = pair[2]?.toLowerCase();
    if (pair[1] === "indent_size") size = pair[2];
  }

  return asIndentation({
    tabs: style === "tab" ? true : style === "space" ? false : undefined,
    width: size === undefined ? undefined : Number(size),
  });
};

export const indentationOf = ({ repository }: { repository: string }): Indentation =>
  fromBiome({ repository }) ??
  fromPrettier({ repository }) ??
  fromEditorconfig({ repository }) ??
  (biomeConfigured({ repository }) ? { style: "tab" } : { style: "space", width: 2 });

export const indent = (indentation: Indentation): string =>
  indentation.style === "tab" ? "\t" : " ".repeat(indentation.width);

// A worktree under ../worktrees/ usually has no node_modules of its own; the clone it belongs to
// does.
const homesOf = ({ repository }: { repository: string }): string[] => {
  const common = attempt(() =>
    execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd: repository,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim(),
  );

  return [...new Set([repository, ...(common ? [dirname(common)] : [])])];
};

const installationOf = ({
  name,
  homes,
}: {
  name: Formatter["name"];
  homes: string[];
}): Formatter | undefined => {
  for (const home of homes) {
    const directory = join(home, "node_modules", packages[name]);
    const text = textOf(join(directory, "package.json"));
    const bin = text === null ? undefined : attempt(() => JSON.parse(text).bin);
    const relative = typeof bin === "string" ? bin : (bin as Record<string, string>)?.[name];
    const entry = relative ? join(directory, relative) : undefined;

    if (entry && existsSync(entry)) return { name, entry, home };
  }

  return undefined;
};

export const formattingOf = ({ repository }: { repository: string }): Formatting => {
  let setting: boolean | undefined;

  try {
    setting = configuration({ from: repository }).format;
  } catch (error) {
    return { status: "invalid", reason: messageOf(error) };
  }

  if (setting === false) return { status: "off" };

  const configured: Formatter["name"][] = [
    ...(prettierConfigured({ repository }) ? (["prettier"] as const) : []),
    ...(biomeConfigured({ repository }) ? (["biome"] as const) : []),
  ];

  if (configured.length === 0) return { status: "none" };

  const homes = homesOf({ repository });
  const found = configured.map((name) => ({ name, installation: installationOf({ name, homes }) }));
  const missing = found.filter(({ installation }) => !installation).map(({ name }) => name);

  if (missing.length > 0) return { status: "missing", names: missing };

  return {
    status: "ready",
    formatters: found.map(({ installation }) => installation as Formatter),
  };
};

export const spawnPipe: Pipe = ({ command, args, cwd, stdin }) => {
  const result = spawnSync(command, args, {
    cwd,
    input: stdin,
    encoding: "utf8",
    timeout: 10_000,
    windowsHide: true,
  });

  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};

type Place = { cwd: string; path: string; ignore: string[] };

// Prettier loads the plugins its configuration names from its working directory, and a worktree
// without node_modules has none. It then runs from the clone that holds them, given the file by
// its absolute path, which still finds the worktree's configuration, and the worktree's ignore
// files, which it would otherwise read from the clone.
const placeOf = ({
  formatter,
  repository,
  path,
}: {
  formatter: Formatter;
  repository: string;
  path: string;
}): Place =>
  formatter.name !== "prettier" || formatter.home === repository
    ? { cwd: repository, path, ignore: [] }
    : {
        cwd: formatter.home,
        path: join(repository, path),
        ignore: [".gitignore", ".prettierignore"].map(
          (name) => `--ignore-path=${join(repository, name)}`,
        ),
      };

const argumentsOf = ({ formatter, place }: { formatter: Formatter; place: Place }): string[] =>
  formatter.name === "prettier"
    ? [
        formatter.entry,
        "--no-color",
        "--ignore-unknown",
        `--stdin-filepath=${place.path}`,
        ...place.ignore,
      ]
    : [formatter.entry, "format", "--colors=off", `--stdin-file-path=${place.path}`];

// Prettier answers nothing both for a file type it does not know and for a file of blank lines
// it knows: only its file info tells the two apart, so it is asked in that one case.
const blankAndKnown = ({
  formatter,
  repository,
  path,
  text,
  pipe,
}: {
  formatter: Formatter;
  repository: string;
  path: string;
  text: string;
  pipe: Pipe;
}): boolean => {
  if (formatter.name !== "prettier" || text.trim() !== "") return false;

  const place = placeOf({ formatter, repository, path });
  const info = pipe({
    command: process.execPath,
    args: [formatter.entry, "--file-info", place.path, ...place.ignore],
    cwd: place.cwd,
    stdin: "",
  });

  if (info.status !== 0) return false;

  try {
    return typeof JSON.parse(info.stdout).inferredParser === "string";
  } catch {
    return false;
  }
};

// A Prettier error that is not about the file, such as a plugin it cannot load, comes with its
// stack trace: paths into Prettier's own code, which tell neither the model nor the user anything.
const stackFrame = /^(\[error\])?\s+at /;

const firstLines = (text: string): string =>
  text
    .trim()
    .split(/\r?\n/)
    .filter((line) => !stackFrame.test(line))
    .slice(0, 5)
    .join("\n");

const frontMatterAdvice = {
  biome: 'add "markdown": { "parser": { "frontmatter": true } } to its configuration',
  prettier: "look at how it is set to read this file",
} as const;

// A formatter that does not know a front matter reads it as prose, and can move a key into the list
// above it: Biome does so with its default settings since 2.6.2. ccgh lives on what these lines say.
const keepsFrontMatter = ({ before, after }: { before: string; after: string }): boolean => {
  const said = attempt(() => parseFrontMatter(before).data);

  return (
    said === undefined ||
    isDeepStrictEqual(
      attempt(() => parseFrontMatter(after).data),
      said,
    )
  );
};

// `path` is relative to the repository, with forward slashes: it decides which configuration,
// ignore file and parser apply, and nothing is read from it.
export const formatText = ({
  formatters,
  repository,
  path,
  text,
  pipe = spawnPipe,
}: {
  formatters: Formatter[];
  repository: string;
  path: string;
  text: string;
  pipe?: Pipe;
}): Formatted => {
  let current = text;
  const by: string[] = [];

  for (const formatter of formatters) {
    const place = placeOf({ formatter, repository, path });
    const result = pipe({
      command: process.execPath,
      args: argumentsOf({ formatter, place }),
      cwd: place.cwd,
      stdin: current,
    });

    const answeredNothing = result.status === 0 && result.stdout === "" && current !== "";

    // Prettier answers nothing at all for a file type it does not know.
    if (answeredNothing && !blankAndKnown({ formatter, repository, path, text: current, pipe })) {
      continue;
    }

    if (result.status === 0) {
      if (!keepsFrontMatter({ before: current, after: result.stdout })) {
        return {
          status: "failed",
          reason: `${formatter.name}: it changes what the front matter says; ${frontMatterAdvice[formatter.name]}`,
        };
      }

      if (result.stdout !== current) by.push(formatter.name);

      current = result.stdout;
      continue;
    }

    // Biome knows Markdown and YAML but formats neither by default: it hands the text back
    // unchanged and exits 1. A real refusal prints nothing on stdout.
    if (formatter.name === "biome" && result.status !== null && result.stdout === current) continue;

    const reason =
      refusalIn({ report: result.stderr }) ||
      firstLines(result.stderr) ||
      (result.status === null
        ? "did not finish within 10 seconds or could not start"
        : `exited with ${result.status} and printed nothing`);

    return { status: "failed", reason: `${formatter.name}: ${reason}` };
  }

  return { status: "formatted", text: current, by };
};

export type Shape = (input: { file: string; text: string }) => string;

export const warnOnStderr = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

// Detected once per command and reported at its first file, so that a missing formatter is said
// once, and never by a command that ends up writing nothing. Whatever cannot be formatted is
// written as it is, and said.
export const hostFormat = ({
  repository,
  warn,
}: {
  repository: string;
  warn: (line: string) => void;
}): Shape => {
  const formatting = formattingOf({ repository });
  let reported = false;

  return ({ file, text }) => {
    if (!reported) {
      reported = true;

      if (formatting.status === "missing") {
        warn(
          `ccgh: ${formatting.names.join(" and ")} configured but not installed; files were written unformatted`,
        );
      }

      if (formatting.status === "invalid") warn(formatting.reason);
    }

    if (formatting.status !== "ready") return text;

    const path = relative(repository, file).split(sep).join("/");
    const result = formatText({ formatters: formatting.formatters, repository, path, text });

    if (result.status === "formatted") return result.text;

    warn(`ccgh: could not format ${path}: ${result.reason}`);

    return text;
  };
};
