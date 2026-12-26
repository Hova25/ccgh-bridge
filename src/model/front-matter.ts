import { isDeepStrictEqual } from "node:util";
import { boolYaml11Tag, CORE_SCHEMA, dump, intCoreTag, intYaml11Tag, load } from "js-yaml";

// CORE_SCHEMA has no timestamp type: an ISO date comes back as the string it was written as, so
// it can be written without the quotes a host's formatter may refuse, here and in CI alike.
const parse = (input: string): Record<string, unknown> =>
  (load(input, { schema: CORE_SCHEMA }) ?? {}) as Record<string, unknown>;

const saysNothing = (block: string): boolean =>
  block.split("\n").every((line) => /^\s*(#|$)/.test(line));

// The one reader of a front matter. It is YAML between two lines of three dashes and nothing else:
// some tools take a word after the opening dashes as the name of another language, ccgh takes none.
export const parseFrontMatter = (
  text: string,
): { data: Record<string, unknown>; content: string } => {
  const document = text.replace(/^\uFEFF/, "");

  if (!document.startsWith("---")) return { data: {}, content: document };

  if (!/^---\r?\n/.test(document)) {
    throw new Error("only YAML front matter is read, and its first line must be exactly ---");
  }

  const rest = document.slice(3);
  const closing = rest.indexOf("\n---");

  if (closing === -1) {
    throw new Error("the front matter is never closed: a line of three dashes must end it");
  }

  const block = rest.slice(0, closing);

  return {
    data: saysNothing(block) ? {} : parse(block),
    content: rest.slice(closing + 4).replace(/^\r?\n?/, ""),
  };
};

const fenced = /^---(\r?\n)([\s\S]*?)^(---(?:\r?\n|$))/m;
const topLevelKey = /^([A-Za-z_][\w-]*)\s*:/;
const blank = /^[ \t]*\r?\n?$/;
// A line at column 0 ends the entry above it, unless it continues a block sequence written
// without indentation, which YAML allows under a key.
const continues = (line: string): boolean => /^[ \t]/.test(line) || /^-( |\r?\n|$)/.test(line);

// Another tool may still read YAML 1.1, where a bare `yes` is a boolean and `12:30:45` a number: both
// are quoted. Its whole schema would quote dates as well.
const writing = CORE_SCHEMA.withTags(boolYaml11Tag, {
  ...intCoreTag,
  checkPattern: (text) => intCoreTag.checkPattern(text) || intYaml11Tag.checkPattern(text),
});

const yaml = (value: unknown): string =>
  dump(value, { schema: writing, quoteStyle: "double", lineWidth: -1 });

// Quoted only when it would be read back as something else than the text it is.
export const scalar = (text: string): string => yaml(text).trimEnd();

const render = ({ key, value, newline }: { key: string; value: unknown; newline: string }) =>
  yaml({ [key]: value }).replaceAll("\n", newline);

// Only the keys a writer owns are rewritten. Re-dumping the whole front matter would undo, in CI
// where no formatter runs, whatever the host's formatter did locally to every other line.
export const patchFrontMatter = ({
  text,
  set,
}: {
  text: string;
  set: Record<string, unknown>;
}): string => {
  const { data } = parseFrontMatter(text);
  const match = fenced.exec(text);

  if (match?.index !== 0) throw new Error("no front matter to patch");

  const newline = match[1] as string;
  const lines = (match[2] as string).split(/(?<=\n)/).filter((line) => line !== "");
  const startOf = (key: string): number =>
    lines.findIndex((line) => topLevelKey.exec(line)?.[1] === key);
  const endOf = (start: number): number => {
    let end = start + 1;

    while (
      end < lines.length &&
      (continues(lines[end] as string) || blank.test(lines[end] as string))
    ) {
      end += 1;
    }

    while (end > start + 1 && blank.test(lines[end - 1] as string)) end -= 1;

    return end;
  };

  for (const [key, value] of Object.entries(set)) {
    const start = startOf(key);
    const replacement = value === undefined ? [] : [render({ key, value, newline })];

    if (start === -1) lines.push(...replacement);
    else lines.splice(start, endOf(start) - start, ...replacement);
  }

  const patched = `---${newline}${lines.join("")}${match[3]}${text.slice(match[0].length)}`;
  const expected: Record<string, unknown> = { ...data };

  for (const [key, value] of Object.entries(set)) {
    if (value === undefined) delete expected[key];
    else expected[key] = value;
  }

  let reread: Record<string, unknown> | undefined;

  try {
    reread = parseFrontMatter(patched).data;
  } catch {
    reread = undefined;
  }

  // The line model covers every file ccgh writes; anything else is refused before it is written.
  if (!isDeepStrictEqual(reread, expected)) {
    throw new Error("the front matter has a shape this writer cannot patch line by line");
  }

  return patched;
};
