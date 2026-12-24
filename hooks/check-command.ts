// A check is started without a shell, since no shell is the same on every system. Blanks part its
// words and quotes hold one together; nothing else means anything, so a backslash stays the path
// separator Windows takes it for and a pattern reaches the tool that expands it. What only a shell
// could act on is refused: handed over as arguments, `&& bun test` never runs and nothing says so.

export type Check = { words: string[] } | { refusal: string };

const pieces = /"[^"]*"|'[^']*'|[^\s"']+|\s+|["']/g;
// Anywhere in a word, then at its start, then at its end. The others are left alone inside a word,
// where `--grep=a|b` and `x?a=1&b=2` are ordinary arguments.
const operators = [/&&|\|\|/, /^(?:\|&|&>>?|\d*(?:>>?|<{1,3})|[|&;])/, /[|&;]$/];

const operatorIn = (bare: string): string | undefined =>
  operators.map((operator) => operator.exec(bare)?.[0]).find(Boolean);

const needsAShell = (operator: string): Check => ({
  refusal:
    `holds ${operator}, which takes a shell to run, and checks are started without one: ` +
    "list each command on its own, name a script that runs them, or quote it if it is text",
});

export const readCheck = (text: string): Check => {
  const words: string[] = [];
  // The word being read, then the same with its quoted parts masked, where operators are looked for.
  let word: string | null = null;
  let bare = "";

  const endWord = (): string | undefined => {
    const operator = operatorIn(bare);

    if (word !== null) words.push(word);
    word = null;
    bare = "";

    return operator;
  };

  for (const [piece] of text.trim().matchAll(pieces)) {
    if (piece === '"' || piece === "'") return { refusal: "leaves a quote open" };

    if (piece.trim() === "") {
      const operator = endWord() ?? (/[\r\n]/.test(piece) ? "a line break" : undefined);

      if (operator) return needsAShell(operator);
    } else {
      const quoted = piece.startsWith('"') || piece.startsWith("'");

      word = `${word ?? ""}${quoted ? piece.slice(1, -1) : piece}`;
      bare += quoted ? '"' : piece;
    }
  }

  const operator = endWord();

  if (operator) return needsAShell(operator);

  return words[0] ? { words } : { refusal: "names no command" };
};
