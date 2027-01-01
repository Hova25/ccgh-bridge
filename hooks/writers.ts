// What each program that writes takes for the files it writes, from the words that follow its name.

// Stands for a file only the running command knows: one `find` or `xargs` supplies, say.
export const unknownFile = "{}";

export const isKnown = (target: string): boolean => !/\{\}|(?<!\\)[$`]/.test(target);

type Option = { name: string; value: string };
type Grammar = {
  // Short options that take the rest of the word as their value, or the next word without one.
  valued: string;
  // Those that take the rest of the word only, be it empty.
  attached: string;
  // Long options that take a value.
  long: string[];
  // The first operand ends the options.
  stops?: true;
};

// GNU programs take any beginning of a long option's name.
const isLong = ({ name, full }: { name: string; full: string }): boolean =>
  name.length > 1 && full.startsWith(name);

const read = ({
  words,
  grammar,
}: {
  words: string[];
  grammar: Grammar;
}): { options: Option[]; operands: string[] } => {
  const options: Option[] = [];
  const operands: string[] = [];

  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] as string;

    if (word === "--" || (grammar.stops && !/^-./.test(word))) {
      operands.push(...words.slice(word === "--" ? at + 1 : at));
      break;
    }

    if (word.startsWith("--")) {
      const [name = "", attached] = word.slice(2).split(/=(.*)/s);
      const takesNext =
        attached === undefined && grammar.long.some((full) => isLong({ name, full }));

      options.push({ name, value: attached ?? (takesNext ? (words[at + 1] ?? "") : "") });
      if (takesNext) at += 1;
    } else if (/^-./.test(word)) {
      for (const [index, name] of [...word].entries()) {
        const rest = word.slice(index + 1);

        if (index === 0) continue;
        if (grammar.valued.includes(name)) {
          options.push({ name, value: rest || (words[at + 1] ?? "") });
          if (rest === "") at += 1;
          break;
        }

        options.push({ name, value: rest });
        if (grammar.attached.includes(name)) break;
      }
    } else {
      operands.push(word);
    }
  }

  return { options, operands };
};

type Editor = {
  grammar: Grammar;
  // The options that give the program, without which the first operand is the program.
  programs: string[];
  inPlace: (option: Option) => boolean;
};

const edited =
  ({ grammar, programs, inPlace }: Editor) =>
  (words: string[]): string[] => {
    const { options, operands } = read({ words, grammar });

    if (!options.some(inPlace)) return [];

    return options.some(({ name }) => programs.includes(name)) ? operands : operands.slice(1);
  };

const sed = edited({
  grammar: { valued: "efl", attached: "iI", long: ["expression", "file", "line-length"] },
  programs: ["e", "f", "expression", "file"],
  inPlace: ({ name }) => name === "i" || name === "I" || isLong({ name, full: "in-place" }),
});

// On macOS the suffix is a word of its own, empty for none, which GNU would read as the script.
const withoutEmptySuffix = (words: string[]): string[] =>
  words.filter((word, at) => word !== "" || !/^-[a-zA-Z]*[iI]$/.test(words[at - 1] ?? ""));

const perl = edited({
  grammar: { valued: "eEI", attached: "iMmF", long: [], stops: true },
  programs: ["e", "E"],
  inPlace: ({ name }) => name === "i",
});

const ruby = edited({
  grammar: { valued: "eICErX", attached: "iFKWT", long: [], stops: true },
  programs: ["e"],
  inPlace: ({ name }) => name === "i",
});

const awk = edited({
  grammar: {
    valued: "fvFielE",
    attached: "",
    long: ["file", "assign", "field-separator", "include", "source", "load", "exec"],
    stops: true,
  },
  programs: ["f", "e", "E", "file", "source", "exec"],
  inPlace: ({ name, value }) =>
    (name === "i" || name === "include") && /(?:^|\/)inplace(?:\.awk)?$/.test(value),
});

const tee = (words: string[]): string[] =>
  read({ words, grammar: { valued: "", attached: "", long: [] } }).operands;

const dd = (words: string[]): string[] =>
  words.flatMap((word) => (word.startsWith("of=") ? [word.slice("of=".length)] : []));

const copyGrammar: Grammar = { valued: "tS", attached: "", long: ["target-directory", "suffix"] };

const copied = (words: string[]): { sources: string[]; targets: string[] } => {
  const { options, operands } = read({ words, grammar: copyGrammar });
  const directory = options.find(
    ({ name }) => name === "t" || isLong({ name, full: "target-directory" }),
  );

  return directory
    ? { sources: operands, targets: [directory.value] }
    : { sources: operands.slice(0, -1), targets: operands.slice(-1) };
};

const cp = (words: string[]): string[] => copied(words).targets;

// What a move takes out of a directory is a change to that directory.
const mv = (words: string[]): string[] => {
  const { sources, targets } = copied(words);

  return [...sources, ...targets];
};

const parameters = {
  destination: ["-destination"],
  path: ["-path", "-literalpath", "-filepath", "-pspath", "-lp"],
  name: ["-name"],
  value: [
    "-value",
    "-encoding",
    "-filter",
    "-include",
    "-exclude",
    "-credential",
    "-stream",
    "-width",
    "-inputobject",
    "-itemtype",
    "-type",
    "-target",
    "-delimiter",
    "-fromsession",
    "-tosession",
    "-erroraction",
    "-ea",
    "-warningaction",
    "-errorvariable",
    "-outvariable",
  ],
};

type Parameter = keyof typeof parameters;

// PowerShell takes any beginning of a parameter's name. One not listed here is a switch.
const parameterOf = (word: string): Parameter | undefined =>
  (Object.keys(parameters) as Parameter[]).find((kind) =>
    parameters[kind].some((full) => full.startsWith(word.toLowerCase())),
  );

// `a, b` is one argument.
const withListsJoined = (words: string[]): string[] => {
  const joined: string[] = [];

  for (const word of words) {
    const last = joined.at(-1);

    if (last !== undefined && (last.endsWith(",") || word.startsWith(","))) {
      joined[joined.length - 1] = `${last}${word}`;
    } else {
      joined.push(word);
    }
  }

  return joined;
};

type Arguments = Record<Parameter, string[]> & { operands: string[] };

const readCmdlet = (words: string[]): Arguments => {
  const found: Arguments = { destination: [], path: [], name: [], value: [], operands: [] };
  const joined = withListsJoined(words);

  for (let at = 0; at < joined.length; at += 1) {
    const word = joined[at] as string;

    if (!/^-[a-z]/i.test(word)) {
      found.operands.push(word);
      continue;
    }

    const [name = "", attached] = word.split(/:(.*)/s);
    const kind = parameterOf(name);

    if (!kind) continue;
    // An expression in parentheses is no word: its value is not there to read.
    found[kind].push(attached || (joined[at + 1] ?? unknownFile));
    if (!attached) at += 1;
  }

  return found;
};

const orUnknown = (files: string[]): string[] => (files.length > 0 ? files : [unknownFile]);

const setContent = (words: string[]): string[] => {
  const { path, operands } = readCmdlet(words);

  return orUnknown(path.length > 0 ? path : operands.slice(0, 1));
};

const newItem = (words: string[]): string[] => {
  const { path, name, operands } = readCmdlet(words);
  const places = path.length > 0 ? path : operands.slice(0, 1);

  if (name.length === 0) return orUnknown(places);

  return places.length > 0 ? places.map((place) => `${place}/${name[0]}`) : name;
};

const relocated = (words: string[]): { sources: string[]; targets: string[] } => {
  const { destination, path, operands } = readCmdlet(words);

  if (destination.length > 0) {
    return { sources: orUnknown([...path, ...operands]), targets: destination };
  }

  const [sources, targets] =
    path.length > 0 ? [path, operands] : [operands.slice(0, 1), operands.slice(1)];

  return { sources: orUnknown(sources), targets: orUnknown(targets.slice(-1)) };
};

const copyItem = (words: string[]): string[] => relocated(words).targets;

const moveItem = (words: string[]): string[] => {
  const { sources, targets } = relocated(words);

  return [...sources, ...targets];
};

export type Writer = {
  by: string;
  targets: (words: string[]) => string[];
  // Its arguments hold a program, which may run another.
  runsCode?: true;
};

const edit = "an in-place edit";
const cmdlet = "a PowerShell cmdlet";

const shared: Array<[string, Writer]> = [
  ["sed", { by: edit, targets: (words) => sed(withoutEmptySuffix(words)) }],
  ["perl", { by: edit, targets: perl, runsCode: true }],
  ["ruby", { by: edit, targets: ruby, runsCode: true }],
  ["awk", { by: edit, targets: awk, runsCode: true }],
  ["gawk", { by: edit, targets: awk, runsCode: true }],
  ["tee", { by: "tee", targets: tee }],
  ["dd", { by: "dd", targets: dd }],
  ...["set-content", "sc", "add-content", "ac", "out-file"].map((name): [string, Writer] => [
    name,
    { by: cmdlet, targets: setContent },
  ]),
  ...["new-item", "ni"].map((name): [string, Writer] => [name, { by: cmdlet, targets: newItem }]),
  ...["copy-item", "copy", "cpi"].map((name): [string, Writer] => [
    name,
    { by: cmdlet, targets: copyItem },
  ]),
  ...["move-item", "move", "mi"].map((name): [string, Writer] => [
    name,
    { by: cmdlet, targets: moveItem },
  ]),
];

export const inBash = new Map<string, Writer>([
  ...shared,
  ["cp", { by: "cp or mv", targets: cp }],
  ["mv", { by: "cp or mv", targets: mv }],
]);

export const inPowerShell = new Map<string, Writer>([
  ...shared,
  ["cp", { by: "cp or mv", targets: copyItem }],
  ["mv", { by: "cp or mv", targets: moveItem }],
]);
