import { describe, expect, it } from "bun:test";
import { commitMessagesOf } from "./commit-messages";

const readBy = (tool: string) => (command: string) =>
  commitMessagesOf({ tool_name: tool, tool_input: { command } });
const bash = readBy("Bash");
const powerShell = readBy("PowerShell");

const text = (value: string) => [{ kind: "text" as const, text: value }];
const whyNot = (found: ReturnType<typeof commitMessagesOf>): string =>
  found.map((message) => (message.kind === "unreadable" ? message.why : message.kind)).join();

describe("the message of a commit, in Bash", () => {
  it("is every -m, each a paragraph, with the trailers given apart", () => {
    expect(bash(`git commit -m "fix(a): b" -m 'why'`)).toEqual(text("fix(a): b\n\nwhy"));
    expect(bash("git commit -am x")).toEqual(text("x"));
    expect(bash("git commit -qmx")).toEqual(text("x"));
    expect(bash("git commit --message=x")).toEqual(text("x"));
    expect(bash("git commit -S -m x")).toEqual(text("x"));
    expect(bash("git commit -uno -m x")).toEqual(text("x"));
    expect(bash("git commit -Skeym -m x")).toEqual(text("x"));
    expect(bash('git commit --message "-m stays"')).toEqual(text("-m stays"));
    expect(bash("git commit -m x -- -m")).toEqual(text("x"));
    expect(bash(`git commit -m a -m b --trailer Record=x --trailer "C: d"`)).toEqual(
      text("a\n\nb\n\nRecord: x\nC: d"),
    );
  });

  it("is the body of a heredoc, whole, apostrophes and dollars included", () => {
    const body = `fix(a): it doesn't "break" $x \`y\`\n\nwhy`;

    expect(bash(`git commit -F - <<'EOF'\n${body}\nEOF`)).toEqual(text(body));
    expect(bash(`git commit -F- <<\\EOF\n${body}\nEOF`)).toEqual(text(body));
    expect(bash(`git commit --file=- << 'EOF'\n${body}\nEOF`)).toEqual(text(body));
    expect(bash(`cd x && git commit -qm "$(cat <<'EOF'\n${body}\nEOF\n)"`)).toEqual(text(body));
  });

  it("loses the tabs <<- removes, and the backslashes an open heredoc reads", () => {
    expect(bash("git commit -F - <<-EOF\n\tfix(a): b\n\tEOF")).toEqual(text("fix(a): b"));
    expect(bash("git commit -F - <<EOF\ncosts \\$5\nEOF")).toEqual(text("costs $5"));
  });

  it("keeps a dollar the shell leaves alone", () => {
    expect(bash(`git commit -m "costs 5$ or US$ 5"`)).toEqual(text("costs 5$ or US$ 5"));
    expect(bash("git commit -m 'a $x `b`'")).toEqual(text("a $x `b`"));
  });

  it("is read for each commit, wherever the command runs it", () => {
    expect(bash("git commit -m x; git -C ../y commit -m z")).toEqual([...text("x"), ...text("z")]);
    expect(bash(`bash -c "git commit -m 'x y'"`)).toEqual(text("x y"));
    expect(
      bash("git commit -F - <<'EOF'\nx\nEOF\ngit commit --amend -F - <<'EOF'\ny\nEOF"),
    ).toEqual([...text("x"), ...text("y")]);
  });

  it("is none when nothing commits", () => {
    for (const command of ['echo "git commit -m x"', "git log --grep commit", "git status", ""]) {
      expect(bash(command), command).toEqual([]);
    }
  });

  it("is a file, whose trailers are kept apart", () => {
    expect(bash("git commit -F msg.txt --trailer Record:x")).toEqual([
      { kind: "file", file: "msg.txt", trailers: ["Record:x"] },
    ]);
  });

  it("is left as it was by an amend that edits nothing", () => {
    expect(bash("git commit --amend --no-edit")).toEqual([{ kind: "kept" }]);
    expect(bash("git commit --dry-run")).toEqual([{ kind: "kept" }]);
  });

  it.each([
    ['git commit -m "$msg"', "the shell replaces part of it, from $m"],
    ['git commit -m "a `b`"', "a backquote"],
    ['git commit -m "a `b` c"', "a backquote"],
    ['git commit -m x --trailer "Record: $r"', "the shell replaces part of it, from $r"],
    ['git commit -m "$(cat msg.txt)"', "the shell replaces part of it"],
    ["git commit -m $'a\\nb'", "the shell replaces part of it"],
    ["git commit -F - <<EOF\n$HOME\nEOF", "quote the delimiter, <<'EOF'"],
    ["echo x | git commit -F -", "another command hands it over"],
    ["git commit -F - <<'EOF'\nx", "has no end"],
    ["git commit", "open an editor"],
    ["git commit --amend", "open an editor"],
    ["git commit -C HEAD", "--reuse-message takes it from another commit"],
    ["git commit -c HEAD", "--reedit-message takes it from another commit"],
    ["git commit --fixup=abc", "--fixup takes it from another commit"],
    ["git commit --squash abc -m x", "--squash takes it from another commit"],
  ])("cannot be read in %s", (command, why) => {
    expect(whyNot(bash(command))).toContain(why);
  });
});

describe("the message of a commit, in PowerShell", () => {
  it("is a here-string, apostrophes and dollars included", () => {
    const body = "fix(a): it doesn't $x\n\nwhy";

    expect(powerShell(`git commit -m @'\n${body}\n'@`)).toEqual(text(body));
    expect(powerShell(`git commit -m @'\r\na\r\n\r\nb\r\n'@`)).toEqual(text("a\n\nb"));
    expect(powerShell("git commit -m @'\na `b` `n c\n'@")).toEqual(text("a `b` `n c"));
  });

  it("is read with PowerShell's escapes", () => {
    expect(powerShell('git commit -m "a`n`nb costs `$5"')).toEqual(text("a\n\nb costs $5"));
    expect(powerShell("git commit -m 'a $x'")).toEqual(text("a $x"));
    expect(powerShell('git commit -m @"\na`tb costs `$5\n"@')).toEqual(text("a\tb costs $5"));
  });

  it("may be in a file whose path holds backslashes", () => {
    expect(powerShell("git commit -F C:\\tmp\\m.txt")).toEqual([
      { kind: "file", file: "C:/tmp/m.txt", trailers: [] },
    ]);
  });

  it.each([
    ['git commit -m @"\nfix $x\n"@', "use @' and '@"],
    ['git commit -m @"\nfix \\$x\n"@', "use @' and '@"],
    ['git commit -m "a $x"', "from $x"],
    ["$m = @'\na\n'@\ngit commit -m $m", "from $m"],
  ])("cannot be read in %s", (command, why) => {
    expect(whyNot(powerShell(command))).toContain(why);
  });
});
