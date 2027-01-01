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

  it.each([true, false])("asks whether a repository holds the file: %s", (held) => {
    const input = {
      tool_name: "Write",
      tool_input: { file_path: "/data/letter.md", content: "Une lettre pour vous, avec des mots." },
    };
    const context = fake({ configuration: () => french, isHeld: () => held });

    expect(decide({ input, context }) === null).toBe(!held);
  });
});
