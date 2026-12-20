import { describe, expect, it } from "bun:test";
import type { HookInput } from "../context";
import { fake } from "../fake-context";
import { decide } from "./refuse-hook-bypass";

const bash = (command: string): HookInput => ({ tool_name: "Bash", tool_input: { command } });
const powerShell = (command: string): HookInput => ({
  tool_name: "PowerShell",
  tool_input: { command },
});

const verdict = (input: HookInput) => decide({ input, context: fake({}) });

describe("refuse-hook-bypass", () => {
  it("refuses --no-verify, and the prefixes git accepts for it, on any git command", () => {
    for (const command of [
      "git commit -m x --no-verify",
      "git push --no-verify",
      "git merge --no-veri feature",
      "git commit --no-verif -m x",
      "git -C ../worktrees/fix commit --no-verify",
      'cd ../worktrees/fix && git add . && git commit -m "x" --no-verify',
      "rtk git push --no-verify origin main",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing --no-ver");
    }
  });

  it("refuses -n in a short-option word of git commit, up to a letter that takes a value", () => {
    for (const command of ["git commit -n -m x", "git commit -nm x", "git commit -an"]) {
      expect(verdict(bash(command)), command).toContain("-n is --no-verify");
    }

    for (const command of [
      "git commit -uno -m x",
      "git commit -mn",
      "git commit -m -n",
      "git commit -S --amend",
    ]) {
      expect(verdict(bash(command)), command).toBeNull();
    }
  });

  it("refuses an assignment to HUSKY, whatever its value", () => {
    for (const command of [
      "HUSKY=0 git commit -m x",
      "export HUSKY=0",
      "env HUSKY=0 git commit -m x",
      "declare -x HUSKY=0",
      "HUSKY=",
    ]) {
      expect(verdict(bash(command)), command).toContain("setting HUSKY");
    }

    for (const command of ['$env:HUSKY = "0"', '$env:HUSKY="0"; git commit -m x']) {
      expect(verdict(powerShell(command)), command).toContain("setting HUSKY");
    }
  });

  it("refuses core.hooksPath given to git with -c, in any case", () => {
    for (const command of [
      "git -c core.hooksPath=/dev/null commit -m x",
      "git -c core.hookspath= push",
    ]) {
      expect(verdict(bash(command)), command).toContain("core.hooksPath decides");
    }
  });

  it("refuses a skip behind a shell keyword, a group, or a command that runs another", () => {
    for (const command of [
      "{ git commit -n -m x; }",
      "if git commit -n -m x; then echo done; fi",
      "! git commit --no-verify -m x",
      "timeout 60 git push --no-verify",
      "xargs -n 1 git commit -n",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }
  });

  it("refuses a skip inside text the shell runs: substitutions, -c strings, eval", () => {
    for (const command of [
      "x=$(git commit --no-verify -m y)",
      "echo `git push --no-verify`",
      'sh -c "cd . && git commit --no-verify -m x"',
      "bash -lc 'true; HUSKY=0 git commit -m x'",
      "eval git push --no-verify",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }

    expect(verdict(powerShell("pwsh -Command 'git push --no-verify'"))).toContain("Refusing");
  });

  it("lets through what only names them: messages, searches, reads, and other options", () => {
    for (const command of [
      'git commit -m "Refuse --no-verify and HUSKY=0"',
      "git commit -m x -m '--no-verify is refused'",
      "git commit -m --no-verify",
      "git tag -a v1 -m --no-verify",
      ["cat > message.txt <<'EOF'", "git push --no-verify is refused", "EOF"].join("\n"),
      [
        `git commit -m "$(cat <<'EOF'`,
        "Refuse git push --no-verify, HUSKY=0 and git -c core.hooksPath=x",
        "EOF",
        `)"`,
      ].join("\n"),
      "git commit -m 'Explain $(git commit --no-verify)'",
      "rg -- --no-verify hooks/",
      "git log --grep=--no-verify",
      "git grep -n -e --no-verify",
      "git config --get core.hooksPath",
      "git -c core.autocrlf=false commit -m x",
      "git push -n",
      "git log -n 5",
      "echo HUSKY=0",
      "git status # --no-verify",
    ]) {
      expect(verdict(bash(command)), command).toBeNull();
    }

    for (const command of [
      ["git commit -m @'", "The rule doesn't refuse a message about --no-verify", "'@"].join("\n"),
      ['git commit -m @"', "It isn't HUSKY=0 that runs", '"@'].join("\n"),
      "$env:HUSKY",
      "git commit -m 'it''s about --no-verify'",
    ]) {
      expect(verdict(powerShell(command)), command).toBeNull();
    }
  });

  it("names the form it saw and says why", () => {
    const refusal = verdict(bash("git push --no-verify")) ?? "";

    expect(refusal).toContain("Refusing --no-verify: it skips the git hooks");
    expect(refusal).toContain("CI runs the same checks");
  });
});
