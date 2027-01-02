import { isAbsolute } from "node:path";
import type { Decide, HookInput } from "../context";

const text = (input: HookInput): string => {
  const { content, new_string: newString, command } = input?.tool_input ?? {};

  if (content || newString) return content ?? newString ?? "";
  if (command) return /\bgit\s+commit\b/.test(command) ? command : "";

  return "";
};

// JavaScript's \b only knows the letters of English: it sees a word end before an accent. A mark is
// part of the letter it follows, which some scripts write no other way.
const inWord = "[\\p{L}\\p{M}\\p{N}_]";

// One accented letter can be stored in two ways, which read the same and compare as different.
const composed = (written: string): string => written.normalize("NFC");

export const decide: Decide = ({ input, context }) => {
  // No default: which language a repository keeps out of its prose is its own decision.
  const refused = context.configuration().language?.refuse ?? [];

  if (refused.length === 0) return null;

  const words = composed(refused.join("|"));
  const pattern = new RegExp(`(?<!${inWord})(${words})(?!${inWord})`, "giu");
  const found = new Set(
    [...composed(text(input)).matchAll(pattern)].map((match) => (match[1] as string).toLowerCase()),
  );

  if (found.size < 2) return null;

  // A letter kept among someone's own files is no prose of this repository. A file is named in full
  // by the time a rule sees it, and a commit names none.
  const file = input.tool_input?.file_path ?? "";

  if (isAbsolute(file) && context.isHeld?.(file) === false) return null;

  return [
    "This repository refuses the words below in its prose.",
    `Found: ${[...found].sort().join(", ")}.`,
    "Rewrite it, or change language.refuse in ccgh.json.",
  ].join("\n");
};
