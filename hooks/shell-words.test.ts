import { describe, expect, it } from "bun:test";
import {
  commandOf,
  commandsOf,
  gitOf,
  heredocsOf,
  substitutionsOf,
  textsRunBy,
  withoutHeredocBodies,
  withoutHereStrings,
} from "./shell-words";

describe("commandsOf", () => {
  it("splits a line into commands and their words", () => {
    expect(commandsOf("git add . && git commit -m x; git push | tail -1")).toEqual([
      ["git", "add", "."],
      ["git", "commit", "-m", "x"],
      ["git", "push"],
      ["tail", "-1"],
    ]);
  });

  it("keeps a quoted string as one word, without its quotes, empty or not", () => {
    expect(commandsOf(`git commit -m "Refuse --no-verify and HUSKY=0" -m '' x`)).toEqual([
      ["git", "commit", "-m", "Refuse --no-verify and HUSKY=0", "-m", "", "x"],
    ]);
  });

  it("reads an escaped quote inside double quotes as part of the word", () => {
    expect(commandsOf(String.raw`echo "say \"hi\" to C:\Users"`)).toEqual([
      ["echo", String.raw`say "hi" to C:\Users`],
    ]);
  });

  it("drops a heredoc's body, even inside a command substitution", () => {
    const command = [
      `git commit -m "$(cat <<'EOF'`,
      "Never git push --no-verify; HUSKY=0 is refused (and so is -n)",
      "EOF",
      `)" && git push`,
    ].join("\n");

    expect(commandsOf(command)).toEqual([
      ["git", "commit", "-m", "$(cat <<'EOF'\n)"],
      ["git", "push"],
    ]);
  });

  it("keeps the lines after a heredoc marker that has no closing line", () => {
    expect(commandsOf(`echo "use <<EOF"\ngit push --no-verify`)).toEqual([
      ["echo", "use <<EOF"],
      ["git", "push", "--no-verify"],
    ]);
  });

  it("makes a redirection its own word, without the descriptor before it", () => {
    expect(commandsOf("echo x >> .git/config 2>/dev/null; echo y >.git/HEAD 2>&1")).toEqual([
      ["echo", "x", ">>", ".git/config", ">", "/dev/null"],
      ["echo", "y", ">", ".git/HEAD"],
    ]);
  });

  it("keeps a command substitution in one word, parentheses included", () => {
    expect(commandsOf("x=$(git rev-parse HEAD) git commit")).toEqual([
      ["x=$(git rev-parse HEAD)", "git", "commit"],
    ]);
  });

  it("skips a comment, and a line continuation", () => {
    expect(commandsOf("git status # --no-verify\ngit \\\n  push")).toEqual([
      ["git", "status"],
      ["git", "push"],
    ]);
  });

  it("splits on parentheses and newlines too", () => {
    expect(commandsOf("(cd x && git commit)\ngit push")).toEqual([
      ["cd", "x"],
      ["git", "commit"],
      ["git", "push"],
    ]);
  });
});

describe("withoutHeredocBodies", () => {
  it("leaves a here-string alone", () => {
    expect(withoutHeredocBodies("cat <<<EOF\nnext\nEOF")).toBe("cat <<<EOF\nnext\nEOF");
  });

  it("drops the body and its closing line, indented or with a carriage return", () => {
    expect(withoutHeredocBodies("cat <<-END\n\tbody\n\tEND\r\nafter")).toBe("cat <<-END\nafter");
  });
});

describe("what runs inside text", () => {
  it("keeps a backquoted command in one word", () => {
    expect(commandsOf("echo `git push --no-verify` done")).toEqual([
      ["echo", "`git push --no-verify`", "done"],
    ]);
  });

  it("finds the commands of $(…), nested ones included, and of backquotes", () => {
    expect(substitutionsOf("x=$(git commit $(echo -n) -m y)")).toEqual([
      "git commit $(echo -n) -m y",
    ]);
    expect(substitutionsOf("a`git push`b")).toEqual(["git push"]);
    expect(substitutionsOf("plain")).toEqual([]);
  });

  it("gives each heredoc's body with the line that opened it", () => {
    expect(heredocsOf("bash <<'EOF'\ngit push\nEOF\ncat <<END\nx\nEND")).toEqual([
      { opener: "bash <<'EOF'", body: "git push" },
      { opener: "cat <<END", body: "x" },
    ]);
  });

  it("turns a PowerShell here-string into an empty word, apostrophes and all", () => {
    expect(withoutHereStrings("git commit -m @'\nIt doesn't; rm x\n'@ && git push")).toBe(
      "git commit -m '' && git push",
    );
    expect(withoutHereStrings('git commit -m @"\nIt\'s "quoted"\n"@')).toBe("git commit -m ''");
  });
});

describe("commandOf", () => {
  it("sets aside assignments, keywords, and what runs its arguments as a command", () => {
    for (const words of [
      ["HUSKY=0", "git", "push"],
      ["if", "!", "git", "push"],
      ["{", "rtk", "git", "push"],
      ["env", "-u", "PATH", "git", "push"],
      ["timeout", "-k", "5", "60", "git", "push"],
      ["xargs", "-n", "1", "git", "push"],
    ]) {
      expect(commandOf(words).command, words.join(" ")).toEqual(["git", "push"]);
    }

    expect(commandOf(["A=1", "B=2", "git"]).variables).toEqual(["A", "B"]);
  });
});

describe("gitOf", () => {
  it("reads git's own options, with their values, then its subcommand", () => {
    expect(gitOf(["git", "-C", "../x", "-c", "a.b=c", "--no-pager", "commit", "-m", "y"])).toEqual({
      options: [
        { name: "-C", value: "../x" },
        { name: "-c", value: "a.b=c" },
        { name: "--no-pager", value: "" },
      ],
      subcommand: "commit",
      rest: ["-m", "y"],
    });
    expect(gitOf(["/usr/bin/git.exe", "--git-dir=.git", "push"])?.subcommand).toBe("push");
    expect(gitOf(["digit", "commit"])).toBeNull();
  });
});

describe("textsRunBy", () => {
  it("gives the text itself, then every text the shell runs inside it", () => {
    expect(textsRunBy("git status")).toEqual(["git status"]);
    expect(textsRunBy("x=`git commit -m y`; echo $(git push)")).toEqual([
      "x=`git commit -m y`; echo $(git push)",
      "git commit -m y",
      "git push",
    ]);
  });

  it("reads the string a shell, eval, PowerShell or cmd is told to run", () => {
    for (const [command, inner] of [
      ["bash -c 'git commit -m y'", "git commit -m y"],
      ["bash -c -- 'git commit -m y'", "git commit -m y"],
      ["sh -lc 'git push'", "git push"],
      ["eval git push", "git push"],
      ["pwsh -Command git push", "git push"],
      ["powershell -c 'git push'", "git push"],
      ["cmd /c git push", "git push"],
    ] as const) {
      expect(textsRunBy(command)[1], command).toBe(inner);
    }
  });

  it("reads a heredoc's body only when the command it is fed to is a shell", () => {
    expect(textsRunBy(["bash <<'EOF'", "git push", "EOF"].join("\n"))[1]).toBe("git push");
    expect(textsRunBy(["cat <<'EOF'", "git push", "EOF"].join("\n"))).toHaveLength(1);
  });

  it("reads nothing inside single quotes or behind a backslash, but what a shell given the string runs", () => {
    for (const command of [
      "git commit -m 'Explain `git commit -n`'",
      "git commit -m 'Explain $(git commit -n)'",
      'git commit -m "Explain \\`git commit -n\\`"',
      'git commit -m "Explain \\$(git commit -n)"',
      "echo \\$(git push)",
    ]) {
      expect(textsRunBy(command), command).toHaveLength(1);
    }

    expect(textsRunBy("bash -c 'echo $(git push)'")).toEqual([
      "bash -c 'echo $(git push)'",
      "echo $(git push)",
      "git push",
    ]);
  });

  it("stops four levels down", () => {
    const deep = "bash -c 'bash -c \"eval eval eval git push\"'";

    expect(textsRunBy(deep)).toHaveLength(5);
  });
});
