import { describe, expect, it } from "bun:test";
import { fake } from "../fake-context";
import { decide } from "./enforce-language";

const write = (content: string) => {
  return { tool_name: "Write", tool_input: { file_path: "src/a.ts", content } };
};

const commit = (message: string) => {
  return { tool_name: "Bash", tool_input: { command: `git commit -m "${message}"` } };
};

// The list the rule carried before it stopped refusing anything by default, kept here so that
// the cases that refuse French still say which words they refuse.
const french = {
  language: {
    refuse: [
      "alors",
      "aussi",
      "avec",
      "cette",
      "dans",
      "des",
      "donc",
      "elle",
      "est",
      "etre",
      "fait",
      "jamais",
      "leur",
      "mais",
      "nous",
      "pas",
      "pour",
      "quand",
      "que",
      "qui",
      "sans",
      "sont",
      "sur",
      "toujours",
      "tous",
      "tout",
      "une",
      "vous",
    ],
  },
};

describe("enforce-language", () => {
  it("accepts English prose", () => {
    expect(
      decide({
        context: fake({ configuration: () => ({}) }),
        input: write("// the session is closed when the user signs out"),
      }),
    ).toBeNull();
  });

  it("accepts a single ambiguous word", () => {
    expect(
      decide({
        context: fake({ configuration: () => french }),
        input: write("const note = frequencyOf('sur');"),
      }),
    ).toBeNull();
  });

  it("refuses a French comment", () => {
    expect(
      decide({
        context: fake({ configuration: () => french }),
        input: write("// la session est fermee quand tous les jetons expirent"),
      }),
    ).toMatch(/est, quand, tous/);
  });

  it("refuses a French test name", () => {
    expect(
      decide({
        context: fake({ configuration: () => french }),
        input: write('it("retourne une erreur pour tous les identifiants", () => {});'),
      }),
    ).not.toBeNull();
  });

  it("refuses a French commit message", () => {
    expect(
      decide({
        context: fake({ configuration: () => french }),
        input: commit("corrige le bug dans une validation sans schema"),
      }),
    ).not.toBeNull();
  });

  it("names the words it found", () => {
    expect(
      decide({
        context: fake({ configuration: () => french }),
        input: write("// pour une session dans le cache"),
      }),
    ).toMatch(/pour/);
  });

  it("refuses nothing when the repository lists nothing", () => {
    expect(
      decide({
        context: fake({ configuration: () => ({}) }),
        input: write("// la session est fermee quand tous les jetons expirent"),
      }),
    ).toBeNull();
  });

  it("is silent when the repository configures an empty list", () => {
    const decision = decide({
      input: write("Ceci est une phrase avec des mots."),
      context: fake({ configuration: () => ({ language: { refuse: [] } }) }),
    });

    expect(decision).toBeNull();
  });

  it("refuses what the repository listed instead", () => {
    const decision = decide({
      input: write("Dies ist ein Satz mit Woertern."),
      context: fake({ configuration: () => ({ language: { refuse: ["dies", "ist", "ein"] } }) }),
    });

    expect(decision).not.toBeNull();
  });

  const saidOf = ({ refuse, content }: { refuse: readonly string[]; content: string }) =>
    decide({
      input: write(content),
      context: fake({ configuration: () => ({ language: { refuse: [...refuse] } }) }),
    }) ?? "";

  it.each([
    { refuse: ["été", "avec"], content: "// avec l'été", found: "avec, été" },
    { refuse: ["à", "où"], content: "// À bord, où tu veux", found: "où, à" },
    { refuse: ["für", "über"], content: "// Über uns, für dich", found: "für, über" },
    { refuse: ["это", "для"], content: "// это для вас", found: "для, это" },
  ])(
    "finds words that begin or end with a letter outside English: $found",
    ({ found, ...given }) => {
      expect(saidOf(given)).toContain(`Found: ${found}.`);
    },
  );

  it.each([
    { refuse: ["pas", "est"], content: "// épas, pasé, arrêtéest" },
    { refuse: ["это", "для"], content: "// поэтому, длят" },
    { refuse: ["है", "हो"], content: "// हैं, हों" },
    { refuse: ["pas", "est"], content: "// pas2, pas_x, est_y, 3est" },
  ])("leaves a word alone inside a longer one: $content", (given) => {
    expect(saidOf(given)).toBe("");
  });

  it.each(["NFC", "NFD"])("reads an accent written as %s, in the list and in the text", (form) => {
    const other = form === "NFC" ? "NFD" : "NFC";
    const refuse = ["été", "déjà"].map((word) => word.normalize(form));
    const content = "// l'été, déjà".normalize(other);

    expect(saidOf({ refuse, content })).toContain("Found: déjà, été.".normalize("NFC"));
  });

  // Each finds nothing in an empty text, so reading ccgh.json lets it through.
  it.each(["(?=-)", "(?<=\\.)", "(?!^)", "(?=\\s)", "-?(?=,)"])(
    "counts no empty word found in a text: %s",
    (entry) => {
      const refuse = ["avec", "pour", entry];

      expect(saidOf({ refuse, content: "// only avec - quoted. ( , )" })).toBe("");
      expect(saidOf({ refuse, content: "// avec - pour. ( , )" })).toContain("Found: avec, pour.");
    },
  );

  it.each([true, false])("asks whether a repository holds the file: %s", (held) => {
    const input = {
      tool_name: "Write",
      tool_input: { file_path: "/data/letter.md", content: "Une lettre pour vous, avec des mots." },
    };
    const context = fake({ configuration: () => french, isHeld: () => held });

    expect(decide({ input, context }) === null).toBe(!held);
  });
});
