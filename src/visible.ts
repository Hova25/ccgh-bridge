// A name may hold a line break or a mark that reorders the text: whoever reads a message must see
// it as it is, not as a name would have it.
export const visible = (name: string): string =>
  name.replace(
    /[\p{C}\p{Zl}\p{Zp}]/gu,
    (character) => `\\u{${(character.codePointAt(0) as number).toString(16)}}`,
  );
