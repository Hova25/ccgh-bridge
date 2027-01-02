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
    return new RegExp(composed(word), flags).test("")
      ? "matches an empty word: an entry has to match at least one character"
      : null;
  } catch (error) {
    const reason = messageOf(error).replace(/^Invalid regular expression: /, "");

    return `is not a valid regular expression: ${reason}`;
  }
};

const patternOf = (words: string[]): RegExp =>
  new RegExp(`(?<!${inWord})(${composed(words.join("|"))})(?!${inWord})`, flags);

// faultOf accepts an entry such as (?=-), which finds nothing in an empty text but an empty word in
// others. No text tried when ccgh.json is read would reveal them all, so they are dropped here.
export const wordsFound = ({ text, words }: { text: string; words: string[] }): Set<string> =>
  new Set(
    [...composed(text).matchAll(patternOf(words))]
      .map((match) => (match[1] as string).toLowerCase())
      .filter((word) => word !== ""),
  );
