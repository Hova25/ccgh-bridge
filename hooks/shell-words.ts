import { basename } from "node:path";

// Reads a command line the way a shell splits it, closely enough to tell an option from the text
// of a message: a quoted string is one word, a heredoc's body is no word at all, and an operator
// ends a command. It is not a shell: expansions are left as written. A `$` or backquote that the
// shell takes literally, inside single quotes or behind a backslash, keeps a backslash before it,
// so that nothing reads it as a substitution.

const heredocMarker = /<<-?\s*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([A-Za-z_][\w-]*))/g;
const separators = new Set([";", "&", "|", "\n", "(", ")"]);
const blanks = new Set([" ", "\t", "\r"]);
const escapable = new Set(['"', "\\", "$", "`"]);

type Heredoc = { opener: string; body: string };
// `literal` when its delimiter is quoted: the shell then expands nothing in the body.
type Document = Heredoc & { delimiter: string; literal: boolean };

const literal = (text: string): string => text.replace(/[$`]/g, "\\$&");

// The text as the shell that is handed it reads it again, its literal `$` and backquotes live.
export const unescaped = (text: string): string => text.replace(/\\([$`])/g, "$1");

const readHeredocs = (text: string): { kept: string[]; documents: Document[] } => {
  const lines = text.split("\n");
  const kept: string[] = [];
  const documents: Document[] = [];
  let index = 0;

  while (index < lines.length) {
    const opener = lines[index] as string;

    kept.push(opener);
    index += 1;

    for (const match of opener.replaceAll("<<<", "   ").matchAll(heredocMarker)) {
      const delimiter = (match[1] ?? match[2] ?? match[3]) as string;
      const end = lines.findIndex((candidate, at) => at >= index && candidate.trim() === delimiter);

      // Without its closing line the marker was text inside quotes, and what follows is commands.
      if (end !== -1) {
        documents.push({
          opener,
          body: lines.slice(index, end).join("\n"),
          delimiter,
          literal: match[3] === undefined || match[0].includes("\\"),
        });
        index = end + 1;
      }
    }
  }

  return { kept, documents };
};

export const withoutHeredocBodies = (text: string): string => readHeredocs(text).kept.join("\n");

export const documentsOf = (text: string): Document[] => readHeredocs(text).documents;

export const heredocsOf = (text: string): Heredoc[] =>
  documentsOf(text).map(({ opener, body }) => ({ opener, body }));

export const commandsOf = (text: string): string[][] => {
  const source = withoutHeredocBodies(text);
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  let open = false;
  let depth = 0;

  const endWord = () => {
    if (open) words.push(word);
    word = "";
    open = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };

  for (let at = 0; at < source.length; at += 1) {
    const char = source[at] as string;
    const next = source[at + 1] ?? "";

    if (char === "'") {
      const close = source.indexOf("'", at + 1);
      const end = close === -1 ? source.length : close;

      word += literal(source.slice(at + 1, end));
      open = true;
      at = end;
    } else if (char === '"') {
      let inner = at + 1;

      while (inner < source.length && source[inner] !== '"') {
        const escaped = source[inner] === "\\" && escapable.has(source[inner + 1] ?? "");

        word += escaped ? literal(source[inner + 1] as string) : source[inner];
        inner += escaped ? 2 : 1;
      }

      open = true;
      at = inner;
    } else if (char === "`") {
      const close = source.indexOf("`", at + 1);
      const end = close === -1 ? source.length : close;

      word += source.slice(at, end + 1);
      open = true;
      at = end;
    } else if (char === "\\" && next !== "") {
      if (next !== "\n") {
        word += literal(next);
        open = true;
      }

      at += 1;
    } else if (char === "#" && !open && depth === 0) {
      const close = source.indexOf("\n", at);

      at = (close === -1 ? source.length : close) - 1;
    } else if (char === "$" && next === "(") {
      depth += 1;
      word += "$(";
      open = true;
      at += 1;
    } else if (depth > 0) {
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
      word += char;
    } else if (char === ">" || (char === "&" && next === ">")) {
      // A descriptor written before the operator belongs to it, not to the command.
      if (/^\d+$/.test(word)) open = false;
      endWord();

      let end = char === "&" ? at + 1 : at;
      const appends = source[end + 1] === ">";

      if (appends || source[end + 1] === "|") end += 1;

      // `>&1` duplicates a descriptor: there is no file to name.
      if (source[end + 1] === "&") {
        end += 1;
        while (/[\d-]/.test(source[end + 1] ?? "")) end += 1;
      } else {
        words.push(appends ? ">>" : ">");
      }

      at = end;
    } else if (separators.has(char)) {
      endCommand();
    } else if (blanks.has(char)) {
      endWord();
    } else {
      word += char;
      open = true;
    }
  }

  endCommand();

  return commands;
};

// A PowerShell here-string holds text, apostrophes included, that a shell reading would take for
// quotes and commands.
const hereString = /@(['"])[ \t]*\r?\n([\s\S]*?)\r?\n\1@/g;

export const replaceHereStrings = ({
  text,
  replace,
}: {
  text: string;
  replace: (found: { quote: string; body: string }) => string;
}): string =>
  text.replace(hereString, (_, quote: string, body: string) => replace({ quote, body }));

export const withoutHereStrings = (text: string): string =>
  replaceHereStrings({ text, replace: () => "''" });

// What runs inside a word: `$(…)`, nested ones included, and backquotes.
export const substitutionsOf = (word: string): string[] => {
  const found: string[] = [];

  for (let at = 0; at < word.length; at += 1) {
    if (word[at] === "\\") {
      at += 1;
    } else if (word[at] === "`") {
      const close = word.indexOf("`", at + 1);

      if (close === -1) break;
      found.push(word.slice(at + 1, close));
      at = close;
    } else if (word.startsWith("$(", at)) {
      let depth = 1;
      let end = at + 2;

      while (end < word.length && depth > 0) {
        if (word[end] === "(") depth += 1;
        if (word[end] === ")") depth -= 1;
        end += 1;
      }

      found.push(word.slice(at + 2, depth === 0 ? end - 1 : end));
      at = end - 1;
    }
  }

  return found;
};

const assignment = /^[A-Za-z_][A-Za-z0-9_]*=/;
const wrappers = new Set(["rtk", "command", "exec", "sudo", "nice", "time", "nohup", "builtin"]);
const keywords = new Set(["if", "then", "elif", "else", "do", "while", "until", "!", "{", "}"]);
// Options of these that take the next word as their value.
const valueOptions: Record<string, Set<string>> = {
  env: new Set(["-u", "-C", "-S", "--unset", "--chdir"]),
  timeout: new Set(["-s", "-k", "--signal", "--kill-after"]),
  xargs: new Set(["-I", "-n", "-L", "-P", "-d", "-a", "-E", "-s", "--max-args", "--delimiter"]),
};

export const commandOf = (words: string[]): { variables: string[]; command: string[] } => {
  const variables: string[] = [];
  let at = 0;

  while (at < words.length) {
    const word = words[at] as string;
    const options = valueOptions[word];

    if (assignment.test(word)) {
      variables.push(word.slice(0, word.indexOf("=")));
      at += 1;
    } else if (options) {
      at += 1;
      while ((words[at] ?? "").startsWith("-")) at += options.has(words[at] as string) ? 2 : 1;
      // A duration comes before the command timeout runs.
      if (word === "timeout") at += 1;
    } else if (wrappers.has(word) || keywords.has(word)) {
      at += 1;
    } else {
      break;
    }
  }

  return { variables, command: words.slice(at) };
};

// The options git takes before its subcommand that read the next word as their value.
const gitValueOptions = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--config-env",
]);

export const gitOf = (
  command: string[],
): {
  options: Array<{ name: string; value: string }>;
  subcommand: string;
  rest: string[];
} | null => {
  if (!/(?:^|[\\/])git(?:\.exe)?$/i.test(command[0] ?? "")) return null;

  const options: Array<{ name: string; value: string }> = [];
  let at = 1;

  while (at < command.length && (command[at] as string).startsWith("-")) {
    const [name = "", attached] = (command[at] as string).split(/=(.*)/s);
    const separate = attached === undefined && gitValueOptions.has(name);
    const value = attached ?? (separate ? (command[at + 1] ?? "") : "");

    options.push({ name, value });
    at += separate ? 2 : 1;
  }

  return { options, subcommand: command[at] ?? "", rest: command.slice(at + 1) };
};

export const programOf = (word: string): string =>
  basename(word.replaceAll("\\", "/"))
    .toLowerCase()
    .replace(/\.exe$/, "");

const shells = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const powerShells = new Set(["pwsh", "powershell"]);
// Text run inside text run inside text: deeper than anything written by hand.
const depthLimit = 4;

// PowerShell takes any prefix of a parameter's name.
const isCommandParameter = (word: string): boolean =>
  word.length > 1 && "-command".startsWith(word.toLowerCase());

// The text a command hands to a shell to run as a command.
const runTextsOf = (words: string[]): string[] => {
  const { command } = commandOf(words);
  const name = programOf(command[0] ?? "");
  const after = (at: number) => (at > 0 ? command.slice(at + 1) : []);
  const texts: string[] = [];

  if (name === "eval") texts.push(command.slice(1).join(" "));
  if (shells.has(name)) {
    const flag = command.findIndex((word) => /^-[a-z]*c[a-z]*$/i.test(word));
    const [first, ...rest] = after(flag);

    texts.push(...(first === "--" ? rest : [first ?? ""]).slice(0, 1));
  }
  if (powerShells.has(name)) texts.push(after(command.findIndex(isCommandParameter)).join(" "));
  if (name === "cmd")
    texts.push(after(command.findIndex((word) => /^\/[ck]$/i.test(word))).join(" "));

  return texts.map(unescaped);
};

const walk = ({ text, depth }: { text: string; depth: number }): string[] => {
  if (depth >= depthLimit) return [text];

  const inner: string[] = [];

  for (const words of commandsOf(text)) {
    inner.push(...words.flatMap(substitutionsOf), ...runTextsOf(words));
  }

  // A heredoc is text, unless the command it is fed to is a shell.
  for (const { opener, body } of heredocsOf(text)) {
    const fed = commandsOf(opener).some((words) =>
      shells.has(programOf(commandOf(words).command[0] ?? "")),
    );

    if (fed) inner.push(body);
  }

  return [
    text,
    ...inner
      .filter((nested) => nested.trim() !== "")
      .flatMap((nested) => walk({ text: nested, depth: depth + 1 })),
  ];
};

// The text itself, then every text the shell runs inside it, up to four levels down.
export const textsRunBy = (text: string): string[] => walk({ text, depth: 0 });
