import { describe, expect, it } from "bun:test";
import { readCheck } from "./check-command";

describe("a listed check", () => {
  it.each<[string, string[]]>([
    ["bun run lint", ["bun", "run", "lint"]],
    ["  bun \t run   lint ", ["bun", "run", "lint"]],
    ['eslint "src/**/*.ts"', ["eslint", "src/**/*.ts"]],
    ["eslint 'src/**/*.ts'", ["eslint", "src/**/*.ts"]],
    ["eslint src/**/*.ts", ["eslint", "src/**/*.ts"]],
    ['tool --name="two words" x', ["tool", "--name=two words", "x"]],
    [`tool "it's" 'say "hi"'`, ["tool", "it's", 'say "hi"']],
    ['tool "" last', ["tool", "", "last"]],
    ["tools\\check.exe C:\\a\\", ["tools\\check.exe", "C:\\a\\"]],
    ["bun -e process.exit(1)", ["bun", "-e", "process.exit(1)"]],
    ["bun -e a();b()", ["bun", "-e", "a();b()"]],
    ["mocha --grep=a|b", ["mocha", "--grep=a|b"]],
    ["curl x?a=1&b=2", ["curl", "x?a=1&b=2"]],
    ['tool "a && b" ";"', ["tool", "a && b", ";"]],
    ['tool "a\nb"', ["tool", "a\nb"]],
  ])("is read as its words: %j", (text, words) => {
    expect(readCheck(text)).toEqual({ words });
  });

  it.each([
    ["a && b", "&&"],
    ["a&&b", "&&"],
    ['"a"&&"b"', "&&"],
    ["a || b", "||"],
    ["a | b", "|"],
    ["a |& b", "|&"],
    ["a ; b", ";"],
    ["a; b", ";"],
    ["a & b", "&"],
    ["a > out.txt", ">"],
    ["a >out.txt", ">"],
    ["a 2>&1", "2>"],
    ["a &> out.txt", "&>"],
    ["a < in.txt", "<"],
    ["a\nb", "a line break"],
    ["a\r\nb", "a line break"],
  ])("is refused when only a shell could run it whole: %j", (text, operator) => {
    const read = readCheck(text);

    expect(read).toHaveProperty("refusal");
    expect("refusal" in read && read.refusal).toContain(operator);
  });

  it.each(["", "   ", '""'])("is refused when it names no command: %j", (text) => {
    expect(readCheck(text)).toEqual({ refusal: "names no command" });
  });

  it.each(['tool "open', "tool 'open", "tool it's"])(
    "is refused when a quote is left open: %j",
    (text) => {
      expect(readCheck(text)).toEqual({ refusal: "leaves a quote open" });
    },
  );
});
