import { messageOf } from "./errors";

// JavaScript's \b only knows the letters of English: it sees a word end before an accent. A mark is
// part of the letter it follows, which some scripts write no other way.
const inWord = "[\\p{L}\\p{M}\\p{N}_]";

// One accented letter can be stored in two ways, which read the same and compare as different.
const composed = (written: string): string => written.normalize("NFC");

const flags = "giu";

// Why the hook could not look for the word, or null when it can. Asked when ccgh.json is read. The word
// is tried by itself: among others, a bracket left open closes on what follows it.
export const faultOf = (word: string): string | null => {
  try {
    new RegExp(composed(word), flags);

    return null;
  } catch (error) {
    return messageOf(error).replace(/^Invalid regular expression: /, "");
  }
};

const patternOf = (words: string[]): RegExp =>
  new RegExp(`(?<!${inWord})(${composed(words.join("|"))})(?!${inWord})`, flags);

export const wordsFound = ({ text, words }: { text: string; words: string[] }): Set<string> =>
  new Set(
    [...composed(text).matchAll(patternOf(words))].map((match) =>
      (match[1] as string).toLowerCase(),
    ),
  );
