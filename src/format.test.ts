import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installed, hostRepository as repository, withRefusedBiome } from "../tests/host";
import { type Formatter, formatText, formattingOf, indentationOf, type Pipe } from "./format";
import { parseFrontMatter } from "./model/front-matter";

const ready = (root: string) => {
  const formatting = formattingOf({ repository: root });

  if (formatting.status !== "ready") throw new Error(`expected ready, got ${formatting.status}`);

  return formatting.formatters;
};

// A clone that holds Prettier, and a plugin its configuration may name, in its node_modules,
// and a worktree of it that has none: the shape lifecycle work takes under ../worktrees/.
const cloneWithWorktree = async ({ files }: { files: Record<string, string> }) => {
  const clone = await mkdtemp(join(tmpdir(), "format-clone-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: clone, stdio: "ignore" });
  const plugin = join(clone, "node_modules", "prettier-plugin-probe");

  git("init", "-q");

  for (const [name, text] of Object.entries({ ...files, ".gitignore": "node_modules/\n" })) {
    await writeFile(join(clone, name), text, "utf8");
  }

  git("add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, "package.json"),
    '{"name":"prettier-plugin-probe","main":"index.js"}',
  );
  await writeFile(join(plugin, "index.js"), "module.exports = {};\n");
  await symlink(installed.prettier, join(clone, "node_modules", "prettier"), "junction");

  const worktree = join(await mkdtemp(join(tmpdir(), "format-worktrees-")), "w");

  git("worktree", "add", "-q", worktree);

  return worktree;
};

const listed = "---\nimpacts:\n  - app\nvalidated_by: someone\n---\n\n# A\n";
// What Biome 2.6.12 answers for `listed` with its default settings.
const nested = "---\n\nimpacts:\n\n- app\n  validated_by: someone\n\n---\n\n# A\n";

const answering =
  (stdout: string): Pipe =>
  () => ({ status: 0, stdout, stderr: "" });

const probe = (name: Formatter["name"]) => ({
  formatters: [{ name, entry: "/f/bin", home: "/repository" }],
  repository: "/repository",
  path: "docs/a.md",
});

describe("indentationOf", () => {
  it("takes two spaces when nothing says otherwise", async () => {
    expect(indentationOf({ repository: await repository({}) })).toEqual({
      style: "space",
      width: 2,
    });
  });

  it("takes tabs when Biome is configured without saying, since that is its default", async () => {
    const root = await repository({ files: { "biome.json": "{}" } });

    expect(indentationOf({ repository: root })).toEqual({ style: "tab" });
  });

  it("reads Biome's JSON setting before its general one, comments allowed", async () => {
    const root = await repository({
      files: {
        "biome.jsonc": `{
          // the project's choice
          "formatter": { "indentStyle": "tab" },
          "json": { "formatter": { "indentStyle": "space", "indentWidth": 4 } },
        }`,
      },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "space", width: 4 });
  });

  it("reads Prettier's data configuration when Biome says nothing", async () => {
    const root = await repository({ files: { ".prettierrc": "useTabs: true\n" } });

    expect(indentationOf({ repository: root })).toEqual({ style: "tab" });
  });

  it("does not follow a merge in Prettier's data configuration, since Prettier does not", async () => {
    const root = await repository({
      files: { ".prettierrc": "shared: &shared\n  tabWidth: 4\n<<: *shared\n" },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "space", width: 2 });
  });

  it("finds nothing in an empty Prettier configuration", async () => {
    const root = await repository({ files: { ".prettierrc": "" } });

    expect(indentationOf({ repository: root })).toEqual({ style: "space", width: 2 });
  });

  it("reads Prettier's key in package.json", async () => {
    const root = await repository({
      files: { "package.json": JSON.stringify({ prettier: { tabWidth: 4 } }) },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "space", width: 4 });
  });

  it("falls back to .editorconfig, the last matching section winning", async () => {
    const root = await repository({
      files: {
        ".editorconfig":
          "root = true\n\n[*]\nindent_style = space\n\n[*.json]\nindent_style = tab\n",
      },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "tab" });
  });

  it("ignores .editorconfig sections that do not cover ccgh.json", async () => {
    const root = await repository({ files: { ".editorconfig": "[*.md]\nindent_style = tab\n" } });

    expect(indentationOf({ repository: root })).toEqual({ style: "space", width: 2 });
  });
});

describe("formattingOf", () => {
  it("is none when nothing is configured", async () => {
    expect(formattingOf({ repository: await repository({}) })).toEqual({ status: "none" });
  });

  it("is off when ccgh.json says so, whatever is installed", async () => {
    const root = await repository({
      files: { "ccgh.json": '{ "format": false }', ".prettierrc": "{}" },
      install: ["prettier"],
    });

    expect(formattingOf({ repository: root })).toEqual({ status: "off" });
  });

  it("refuses a format key that is not a boolean instead of guessing", async () => {
    const root = await repository({ files: { "ccgh.json": '{ "format": "no" }' } });

    expect(formattingOf({ repository: root })).toEqual({
      status: "invalid",
      reason: "ccgh.json: format must be true or false",
    });
  });

  it("is missing when a formatter is configured but not installed", async () => {
    const root = await repository({ files: { ".prettierrc": "{}" } });

    expect(formattingOf({ repository: root })).toEqual({ status: "missing", names: ["prettier"] });
  });

  it("ignores a formatter that is only a dependency, which nothing runs", async () => {
    const root = await repository({
      files: { "package.json": JSON.stringify({ devDependencies: { prettier: "^3" } }) },
      install: ["prettier"],
    });

    expect(formattingOf({ repository: root })).toEqual({ status: "none" });
  });

  it("counts a package script that runs Prettier", async () => {
    const root = await repository({
      files: {
        "package.json": JSON.stringify({ scripts: { "format:check": "prettier --check ." } }),
      },
      install: ["prettier"],
    });

    expect(ready(root).map(({ name }) => name)).toEqual(["prettier"]);
  });

  it("counts a lint-staged command, in package.json or in its own file", async () => {
    const inManifest = await repository({
      files: { "package.json": JSON.stringify({ "lint-staged": { "*.md": "prettier --write" } }) },
      install: ["prettier"],
    });
    const inFile = await repository({
      files: {
        ".lintstagedrc.json": JSON.stringify({ "*": ["npx @biomejs/biome format --write"] }),
      },
      install: ["@biomejs/biome"],
    });

    expect(ready(inManifest).map(({ name }) => name)).toEqual(["prettier"]);
    expect(ready(inFile).map(({ name }) => name)).toEqual(["biome"]);
  });

  it("counts a Husky hook that runs the formatter", async () => {
    const root = await repository({
      files: { ".husky/pre-commit": "bunx prettier --check .\n" },
      install: ["prettier"],
    });

    expect(ready(root).map(({ name }) => name)).toEqual(["prettier"]);
  });

  it("does not take a plugin's name for the formatter", async () => {
    const root = await repository({
      files: {
        "package.json": JSON.stringify({
          scripts: {
            lint: "eslint --plugin eslint-plugin-prettier .",
            site: "prettier-plugin-astro",
          },
        }),
      },
      install: ["prettier"],
    });

    expect(formattingOf({ repository: root })).toEqual({ status: "none" });
  });

  it("takes tabs when a script runs Biome with no configuration, since that is its default", async () => {
    const root = await repository({
      files: { "package.json": JSON.stringify({ scripts: { lint: "biome check" } }) },
    });

    expect(indentationOf({ repository: root })).toEqual({ style: "tab" });
  });

  it("lists Prettier before Biome when both are ready", async () => {
    const root = await repository({
      files: { ".prettierrc": "{}", "biome.json": "{}" },
      install: ["prettier", "@biomejs/biome"],
    });

    expect(ready(root).map(({ name }) => name)).toEqual(["prettier", "biome"]);
  });

  it("finds the formatter in the clone when a worktree has no node_modules", async () => {
    const clone = await mkdtemp(join(tmpdir(), "format-clone-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: clone, stdio: "ignore" });

    git("init", "-q");
    await writeFile(join(clone, ".prettierrc"), "{}", "utf8");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
    await mkdir(join(clone, "node_modules"), { recursive: true });
    await symlink(installed.prettier, join(clone, "node_modules", "prettier"), "junction");

    const worktree = join(await mkdtemp(join(tmpdir(), "format-worktrees-")), "w");

    git("worktree", "add", "-q", worktree);

    expect(ready(worktree).map(({ name }) => name)).toEqual(["prettier"]);
  });
});

describe("formatText", () => {
  it("formats with the host's Prettier settings", async () => {
    const root = await repository({
      files: { ".prettierrc": '{"singleQuote": true}' },
      install: ["prettier"],
    });

    expect(
      formatText({ formatters: ready(root), repository: root, path: "a.yml", text: 'a: "x: y"\n' }),
    ).toEqual({ status: "formatted", text: "a: 'x: y'\n", by: ["prettier"] });
  });

  it("formats ccgh.json with Biome's defaults", async () => {
    const root = await repository({ files: { "biome.json": "{}" }, install: ["@biomejs/biome"] });
    const text = `${JSON.stringify({ check: ["bun test"], action: "./" }, null, 2)}\n`;

    expect(
      formatText({ formatters: ready(root), repository: root, path: "ccgh.json", text }),
    ).toEqual({
      status: "formatted",
      text: '{\n\t"check": ["bun test"],\n\t"action": "./"\n}\n',
      by: ["biome"],
    });
  });

  it("leaves a file Biome does not format here as it was", async () => {
    const root = await repository({ files: { "biome.json": "{}" }, install: ["@biomejs/biome"] });
    const text = "# Title\n\n*  item\n";

    expect(formatText({ formatters: ready(root), repository: root, path: "a.md", text })).toEqual({
      status: "formatted",
      text,
      by: [],
    });
  });

  it("leaves a file Prettier ignores as it was", async () => {
    const root = await repository({
      files: { ".prettierrc": "{}", ".prettierignore": "a.md\n" },
      install: ["prettier"],
    });
    const text = "*  item\n";

    expect(formatText({ formatters: ready(root), repository: root, path: "a.md", text })).toEqual({
      status: "formatted",
      text,
      by: [],
    });
  });

  it("leaves a file type Prettier does not know as it was, never empty", async () => {
    const root = await repository({ files: { ".prettierrc": "{}" }, install: ["prettier"] });

    expect(
      formatText({ formatters: ready(root), repository: root, path: "a.unknown", text: "x\n" }),
    ).toEqual({ status: "formatted", text: "x\n", by: [] });
  });

  it("loads the plugins Prettier's configuration names from the clone, in a worktree", async () => {
    const worktree = await cloneWithWorktree({
      files: { ".prettierrc": '{"singleQuote": true, "plugins": ["prettier-plugin-probe"]}' },
    });

    expect(
      formatText({
        formatters: ready(worktree),
        repository: worktree,
        path: "a.ts",
        text: 'const a = "x";\n',
      }),
    ).toEqual({ status: "formatted", text: "const a = 'x';\n", by: ["prettier"] });
  });

  it("follows a worktree's own Prettier settings and ignore file, not the clone's", async () => {
    const worktree = await cloneWithWorktree({ files: { ".prettierrc": '{"singleQuote": true}' } });
    const text = 'const a = "x";\n';

    await writeFile(join(worktree, ".prettierrc"), '{"singleQuote": false, "semi": false}', "utf8");
    await writeFile(join(worktree, ".prettierignore"), "kept.ts\n", "utf8");

    expect(
      formatText({ formatters: ready(worktree), repository: worktree, path: "a.ts", text }),
    ).toEqual({ status: "formatted", text: 'const a = "x"\n', by: ["prettier"] });
    expect(
      formatText({ formatters: ready(worktree), repository: worktree, path: "kept.ts", text }),
    ).toEqual({ status: "formatted", text, by: [] });
  });

  it("empties a file of blank lines Prettier knows, as its check expects", async () => {
    const root = await repository({ files: { ".prettierrc": "{}" }, install: ["prettier"] });

    expect(
      formatText({ formatters: ready(root), repository: root, path: "a.md", text: "\n\n\n" }),
    ).toEqual({ status: "formatted", text: "", by: ["prettier"] });
  });

  it("leaves blank lines alone in a file type Prettier does not know", async () => {
    const root = await repository({ files: { ".prettierrc": "{}" }, install: ["prettier"] });

    expect(
      formatText({ formatters: ready(root), repository: root, path: "a.unknown", text: "\n\n" }),
    ).toEqual({ status: "formatted", text: "\n\n", by: [] });
  });

  it("reports the formatter's refusal", async () => {
    const root = await repository({ files: { "biome.json": "{}" }, install: ["@biomejs/biome"] });
    const result = formatText({
      formatters: ready(root),
      repository: root,
      path: "ccgh.json",
      text: '{"a": \n',
    });

    expect(result.status).toBe("failed");
    expect(result.status === "failed" && result.reason).toStartWith("biome: ");
  });

  it("reports Prettier's error without the stack trace that follows it", async () => {
    const root = await repository({
      files: { ".prettierrc": '{"plugins": ["prettier-plugin-absent"]}' },
      install: ["prettier"],
    });
    const result = formatText({
      formatters: ready(root),
      repository: root,
      path: "a.ts",
      text: "1;\n",
    });
    const reason = result.status === "failed" ? result.reason : "";

    expect(reason).toContain("Cannot find package 'prettier-plugin-absent'");
    expect(reason).not.toMatch(/^\[error\]\s+at /m);
  });

  it("keeps the lines that show where Prettier's syntax error is", async () => {
    const root = await repository({ files: { ".prettierrc": "{}" }, install: ["prettier"] });
    const result = formatText({
      formatters: ready(root),
      repository: root,
      path: "a.json",
      text: "{ bad\n",
    });

    expect(result.status === "failed" && result.reason).toContain("1 | { bad");
  });

  it.skipIf(process.platform !== "win32")("says when Windows refuses the formatter", async () => {
    const root = await repository({ files: { "biome.json": "{}" }, install: ["@biomejs/biome"] });
    const { program, result } = await withRefusedBiome(() =>
      formatText({ formatters: ready(root), repository: root, path: "a.json", text: "{}\n" }),
    );

    expect(result.status === "failed" && result.reason).toStartWith(
      `biome: Windows did not start ${program}.`,
    );
  });

  it("keeps what the front matter says, whatever the installed Biome does to Markdown", async () => {
    const root = await repository({ files: { "biome.json": "{}" }, install: ["@biomejs/biome"] });
    const result = formatText({
      formatters: ready(root),
      repository: root,
      path: "a.md",
      text: listed,
    });
    const kept = result.status === "formatted" ? result.text : listed;

    expect(parseFrontMatter(kept).data).toEqual(parseFrontMatter(listed).data);
  });

  it("refuses a Biome output that changes the front matter, and names the setting", () => {
    expect(formatText({ ...probe("biome"), text: listed, pipe: answering(nested) })).toEqual({
      status: "failed",
      reason:
        'biome: it changes what the front matter says; add "markdown": { "parser": { "frontmatter": true } } to its configuration',
    });
  });

  it("refuses it from any formatter, whether a value changes or nothing can be read", () => {
    const outputs = [
      listed.replace("someone", "someone else"),
      listed.replace("  - app\n", ""),
      listed.replace("validated_by", "  validated_by"),
      "# A\n",
    ];

    for (const output of outputs) {
      expect(formatText({ ...probe("prettier"), text: listed, pipe: answering(output) })).toEqual({
        status: "failed",
        reason:
          "prettier: it changes what the front matter says; look at how it is set to read this file",
      });
    }
  });

  it("keeps a front matter that is only written differently", () => {
    const output = listed.replace("  - app", "- app").replace("someone", '"someone"');

    expect(formatText({ ...probe("prettier"), text: listed, pipe: answering(output) })).toEqual({
      status: "formatted",
      text: output,
      by: ["prettier"],
    });
  });

  it("has nothing to compare when the front matter could not be read before", () => {
    const text = "---\ntitle: [\n---\n\n*a*\n";
    const output = text.replace("*a*", "_a_");

    expect(formatText({ ...probe("prettier"), text, pipe: answering(output) })).toEqual({
      status: "formatted",
      text: output,
      by: ["prettier"],
    });
  });

  it("reports a formatter that could not finish", () => {
    const silent: Pipe = () => ({ status: null, stdout: "", stderr: "" });

    expect(
      formatText({
        formatters: [{ name: "prettier", entry: "/nowhere", home: "/r" }],
        repository: "/r",
        path: "a.md",
        text: "x\n",
        pipe: silent,
      }),
    ).toEqual({
      status: "failed",
      reason: "prettier: did not finish within 10 seconds or could not start",
    });
  });

  it("passes the path as one argument, so a name never becomes an option or a command", () => {
    let seen: string[] = [];
    const recording: Pipe = ({ args, stdin }) => {
      seen = args;

      return { status: 0, stdout: stdin, stderr: "" };
    };

    formatText({
      formatters: [{ name: "prettier", entry: "/p", home: "/r" }],
      repository: "/r",
      path: "docs/-x $(touch y).md",
      text: "x\n",
      pipe: recording,
    });

    expect(seen).toEqual([
      "/p",
      "--no-color",
      "--ignore-unknown",
      "--stdin-filepath=docs/-x $(touch y).md",
    ]);
  });

  it("runs Prettier from the clone that holds it, with the worktree's file and ignore files", () => {
    let seen = { args: [] as string[], cwd: "" };
    const recording: Pipe = ({ args, cwd, stdin }) => {
      seen = { args, cwd };

      return { status: 0, stdout: stdin, stderr: "" };
    };
    const worktree = join(tmpdir(), "w");
    const clone = join(tmpdir(), "clone");

    formatText({
      formatters: [{ name: "prettier", entry: "/p", home: clone }],
      repository: worktree,
      path: "docs/-x $(touch y).md",
      text: "x\n",
      pipe: recording,
    });

    expect(seen).toEqual({
      cwd: clone,
      args: [
        "/p",
        "--no-color",
        "--ignore-unknown",
        `--stdin-filepath=${join(worktree, "docs/-x $(touch y).md")}`,
        `--ignore-path=${join(worktree, ".gitignore")}`,
        `--ignore-path=${join(worktree, ".prettierignore")}`,
      ],
    });
  });
});
