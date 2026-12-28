import { describe, expect, it } from "bun:test";
import type { HookInput } from "../context";
import { fake } from "../fake-context";
import { decide } from "./check-staged-files";

const commit = { tool_input: { command: "git commit -m x" } };

const context = ({
  files,
  failures = "",
  check = ["bun run lint"],
}: {
  files: string[];
  failures?: string;
  check?: string[];
}) =>
  fake({
    stagedChanges: () => files,
    content: () => "docs/ccgh-bridge",
    check: () => failures,
    configuration: () => ({ check }),
  });

const bash = (command: string): HookInput => ({ tool_name: "Bash", tool_input: { command } });
const powerShell = (command: string): HookInput => ({
  tool_name: "PowerShell",
  tool_input: { command },
});

describe("check-staged-files", () => {
  it("ignores a command that is not a commit", () => {
    const decision = decide({
      input: { tool_input: { command: "git status" } },
      context: context({ files: ["a.ts"], failures: "a.ts:1 arrow-constants" }),
    });

    expect(decision).toBeNull();
  });

  it("allows a commit whose staged files pass", () => {
    expect(decide({ input: commit, context: context({ files: ["a.ts"] }) })).toBeNull();
  });

  it("refuses a commit whose staged files fail, showing what failed", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["a.ts"], failures: "a.ts:1 arrow-constants" }),
    });

    expect(decision).toMatch(/arrow-constants/);
    expect(decision).toMatch(/ccgh\.json/);
  });

  it("leaves alone a commit of text only", () => {
    const decision = decide({
      input: commit,
      context: context({
        files: ["README.md", "docs/ccgh-bridge/app/index.md", "docs/ccgh-bridge/app/flow.svg"],
        failures: "should not be reached",
      }),
    });

    expect(decision).toBeNull();
  });

  // It decides what the linter does, so a commit of it alone can break every check.
  it("checks a commit of biome.json alone", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["biome.json"], failures: "biome.json: unknown rule" }),
    });

    expect(decision).toContain("biome.json: unknown rule");
  });

  it("checks a commit whatever the language of its files", () => {
    for (const file of [
      "A.kt",
      "build.gradle.kts",
      "lib.rs",
      "Cargo.toml",
      "main.go",
      "Dockerfile",
    ]) {
      const decision = decide({
        input: commit,
        context: context({ files: ["README.md", file], failures: `${file}: failed` }),
      });

      expect(decision, file).toContain(`${file}: failed`);
    }
  });

  it("ignores a commit staging nothing at all", () => {
    expect(decide({ input: commit, context: context({ files: [] }) })).toBeNull();
  });

  it("checks astro and mjs files too, not only typescript", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["a.astro", "b"], failures: "b.mjs:4 arrow-constants" }),
    });

    expect(decision).toMatch(/b\.mjs:4/);
  });

  it("checks every JavaScript and TypeScript flavour, React components included", () => {
    for (const file of ["a.tsx", "a.jsx", "a.js", "a.cjs", "a.cts", "a.vue", "a.svelte"]) {
      const decision = decide({
        input: commit,
        context: context({ files: [file], failures: `${file}:1 failed` }),
      });

      expect(decision, file).toContain(`${file}:1 failed`);
    }
  });

  it("is inert when the repository configures no check", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["a.ts"], failures: "a.ts: no semicolon", check: [] }),
    });

    expect(decision).toBeNull();
  });

  it("names the commands it ran, rather than a command from another repository", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["a.ts"], failures: "a.ts: no semicolon" }),
    });

    expect(decision).toContain("a.ts: no semicolon");
    expect(decision).toContain("bun run lint");
  });

  // What the index holds before the command runs is all a hook can read: when the command may
  // stage more, or commits where the reading cannot follow, check runs on everything.
  it("runs check when the command may stage what the hook cannot see, nothing staged before it", () => {
    for (const command of [
      "git add a.ts && git commit -m m",
      "git commit -am m",
      "git commit -a -m m",
      "git commit --all -m m",
      "git commit -m m a.ts",
      "git commit -m m -- a.ts",
      "git commit -i a.ts -m m",
      "git commit --pathspec-from-file=list -m m",
      "git commit $files -m m",
      "git commit {-a,-q} -m m",
      "GIT_INDEX_FILE=/tmp/index git commit -m m",
      "git --git-dir=../.git commit -m m",
      "git --work-tree=/tmp/other commit -m m",
      "git stash pop && git commit -m m",
      "./stage.sh && git commit -m m",
      "git commit -m a && cd ../other && git commit -m b",
    ]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }
  });

  it("runs check for a commit the shell runs inside something else", () => {
    for (const command of [
      "x=`git commit -m m`",
      "x=$(git commit -m m)",
      'echo "$(git commit -m m)"',
      "bash -c 'git commit -m m'",
      'sh -c "cd . && git commit -m m"',
      ["bash <<'EOF'", "git commit -m m", "EOF"].join("\n"),
    ]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }

    for (const command of [
      "& 'C:\\Program Files\\Git\\cmd\\git.exe' commit -m m",
      "pwsh -Command 'git commit -m m'",
      "Invoke-Command -ScriptBlock { git commit -am m }",
      "icm { git commit -m m }",
    ]) {
      const decision = decide({
        input: powerShell(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }
  });

  it("keeps to the staged files for a commit it can read whole, its message in a heredoc", () => {
    for (const command of [
      "git commit -m m",
      "git commit -q -s -m m --no-edit",
      "git -C ../worktrees/x commit --amend --no-edit",
      "git status && git commit -m m",
      [
        `cd ../worktrees/x && git commit -m "$(cat <<'EOF'`,
        "Mention git add a.ts && git commit -am x in the message",
        "EOF",
        `)"`,
      ].join("\n"),
      "git commit -F - <<'EOF'\nMention git commit -a here\nEOF",
    ]) {
      for (const files of [[], ["README.md"]]) {
        const decision = decide({
          input: bash(command),
          context: context({ files, failures: "a.ts: failed" }),
        });

        expect(decision, `${command} ${files}`).toBeNull();
      }

      const staged = decide({
        input: bash(command),
        context: context({ files: ["a.ts"], failures: "a.ts: failed" }),
      });

      expect(staged, command).toContain("a.ts: failed");
    }

    for (const command of [
      ["git commit -m @'", "Mention git add a.ts and git commit -a", "'@"].join("\n"),
      "git commit -m 'It''s done'",
      "& git commit -m m",
      "Set-Location C:\\work\\x; git commit -m m",
    ]) {
      const decision = decide({
        input: powerShell(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toBeNull();
    }
  });

  // The rule judges the index of the directory it resolves from the text, which follows `cd` and
  // `-C` but not a commit spelled otherwise: there it cannot know what is staged.
  it("runs check for a commit spelled in a way the directory resolution does not follow", () => {
    for (const command of [
      "if git commit -m m; then echo done; fi",
      "! git commit -m m",
      "timeout 600 git commit -m m",
      "nohup git commit -m m",
      "/usr/bin/git commit -m m",
      '"git" commit -m m',
    ]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }
  });

  // A git subcommand written as a variable, a splat or an expression may be a commit.
  it("runs check when it cannot read which git subcommand runs", () => {
    for (const command of ["git $sub -m m", "git $(echo commit) -m m"]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }

    for (const command of [
      "$a = @('commit','-m','m'); git @a",
      "Start-Process git -ArgumentList 'commit','-m','m' -Wait -NoNewWindow",
      "saps git 'commit -m m'",
    ]) {
      const decision = decide({
        input: powerShell(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }
  });

  it("does not take text that only names a commit for one", () => {
    for (const command of [
      'echo "git commit -am x"',
      "rg 'git commit' hooks/",
      `gh pr create --title t --body "$(cat <<'EOF'\nRun git add a.ts && git commit -am x\nEOF\n)"`,
    ]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toBeNull();
    }
  });
});
