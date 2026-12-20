import { z } from "zod";
import { messageOf } from "./errors";

export const configurationFile = "ccgh.json";

const text = z.string({ error: "must be a string" }).optional();
const list = (what: string) =>
  z.array(z.string({ error: "must be a string" }), { error: `must be a list of ${what}` });

// Unknown keys are kept rather than rejected: a repository shared between two versions of the
// harness should not break on a key the older one has never heard of.
const schema = z.looseObject(
  {
    content: text,
    title: text,
    repository: text,
    site: text,
    action: text,
    base: text,
    check: list("commands").optional(),
    format: z.boolean({ error: "must be true or false" }).optional(),
    language: z
      .looseObject(
        { refuse: list("words").optional() },
        { error: 'must be an object such as { "refuse": [] }' },
      )
      .optional(),
  },
  { error: "must hold an object" },
);

export type Configuration = z.infer<typeof schema>;

const keyOf = (path: PropertyKey[]): string =>
  path
    .map((key, index) =>
      typeof key === "number" ? `[${key}]` : index === 0 ? String(key) : `.${String(key)}`,
    )
    .join("");

export const parseConfiguration = (source: string): Configuration => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(source);
  } catch (error) {
    // A silent fallback here runs the wrong checks and reports success.
    throw new Error(`${configurationFile} is not valid JSON: ${messageOf(error)}`);
  }

  const result = schema.safeParse(parsed);

  if (result.success) return result.data;

  const { issues } = result.error;

  if (issues.some(({ path }) => path.length === 0)) {
    throw new Error(`${configurationFile} must hold an object`);
  }

  throw new Error(
    `${configurationFile}: ${issues.map(({ path, message }) => `${keyOf(path)} ${message}`).join("; ")}`,
  );
};
