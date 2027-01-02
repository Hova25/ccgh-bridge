import { z } from "zod";
import { messageOf } from "./errors";
import { faultOf } from "./refused-words";

export const configurationFile = "ccgh.json";

const text = z.string({ error: "must be a string" }).optional();
const flag = z.boolean({ error: "must be true or false" }).optional();
const convention = z
  .union([z.boolean(), z.literal("always")], { error: 'must be true, false or "always"' })
  .optional();
const list = (what: string) =>
  z.array(z.string({ error: "must be a string" }), { error: `must be a list of ${what}` });

const words = z.array(
  z.string({ error: "must be a string" }).superRefine((word, context) => {
    const fault = faultOf(word);

    if (fault === null) return;

    context.addIssue({
      code: "custom",
      message: `${JSON.stringify(word)} is not a valid regular expression: ${fault}`,
    });
  }),
  { error: "must be a list of words" },
);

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
    format: flag,
    language: z
      .looseObject(
        { refuse: words.optional() },
        { error: 'must be an object such as { "refuse": [] }' },
      )
      .optional(),
    commits: z
      .looseObject({ convention, ci: flag }, { error: 'must be an object such as { "ci": true }' })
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const withoutNulls = ({ value, keys }: { value: unknown; keys: string[] }): unknown =>
  isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).filter(([key, entry]) => !(entry === null && keys.includes(key))),
      )
    : value;

// The keys inside the settings that are objects.
const nested: Record<string, string[]> = { language: ["refuse"], commits: ["convention", "ci"] };

// Every reader took a null for a missing key before the file was checked, so a file written by
// hand with one has to keep working. Unknown keys are left as they are.
const nullsDropped = (parsed: unknown): unknown => {
  const settings = withoutNulls({ value: parsed, keys: Object.keys(schema.shape) });

  if (!isRecord(settings)) return settings;

  return Object.fromEntries(
    Object.entries(settings).map(([key, value]) => [
      key,
      withoutNulls({ value, keys: nested[key] ?? [] }),
    ]),
  );
};

export const parseConfiguration = (source: string): Configuration => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(source);
  } catch (error) {
    // A silent fallback here runs the wrong checks and reports success.
    throw new Error(`${configurationFile} is not valid JSON: ${messageOf(error)}`);
  }

  const result = schema.safeParse(nullsDropped(parsed));

  if (result.success) return result.data;

  const { issues } = result.error;

  if (issues.some(({ path }) => path.length === 0)) {
    throw new Error(`${configurationFile} must hold an object`);
  }

  throw new Error(
    `${configurationFile}: ${issues.map(({ path, message }) => `${keyOf(path)} ${message}`).join("; ")}`,
  );
};
