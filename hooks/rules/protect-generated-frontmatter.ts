import { isDeepStrictEqual } from "node:util";
import { messageOf } from "../../src/errors";
import { parseFrontMatter } from "../../src/model/front-matter";
import type { Decide, HookInput } from "../context";
import { textAfter } from "../text-after";

const bridgeFields = ["issue", "state", "pr", "merged_at", "synced_at", "github"];
const promotionFields = [
  "validated_by",
  "validated_at",
  "launched_by",
  "launched_at",
  "launched_tasks",
];

type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// A null, an empty list and a missing key all say that nobody has written the field yet.
const filled = (value: unknown): unknown => {
  if (value === undefined || value === "") return null;
  if (Array.isArray(value)) return value.length > 0 ? value : null;
  if (!isRecord(value)) return value;

  const entries = Object.entries(value).filter(([, entry]) => filled(entry) !== null);

  return entries.length > 0 ? Object.fromEntries(entries) : null;
};

const shown = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value);

const readOf = (text: string): { fields: Fields } | { fault: string } => {
  try {
    const { data } = parseFrontMatter(text);

    return isRecord(data) ? { fields: data } : { fault: "it is not a list of keys and values" };
  } catch (error) {
    return { fault: messageOf(error) };
  }
};

type Compared = { before: Fields; after: Fields } | { refusal: string };

// What cannot be compared is refused: letting it through would leave the fields unguarded.
const compared = ({
  call,
  text,
  file,
}: {
  call: NonNullable<HookInput["tool_input"]>;
  text: string | null;
  file: string;
}): Compared => {
  const unknown = "nothing tells whether a generated field changes";

  if (text === null) {
    return { refusal: `Refusing to write ${file}: it exists and cannot be read, so ${unknown}.` };
  }

  const next = textAfter({ call, before: text });

  if (next === null) {
    return {
      refusal: [
        `Refusing to edit ${file}: the text to replace is not in the file, so ${unknown}.`,
        "Read the file again and copy that text exactly.",
      ].join("\n"),
    };
  }

  const before = readOf(text);

  if ("fault" in before) {
    return {
      refusal: [
        `Refusing to write ${file}: its front matter, as it is now, cannot be read: ${before.fault}`,
        `So ${unknown}. Take the file back from git, or have someone repair it by hand.`,
      ].join("\n"),
    };
  }

  const after = readOf(next);

  if ("fault" in after) {
    return {
      refusal: `Refusing to write ${file}: the front matter it would have cannot be read: ${after.fault}`,
    };
  }

  return { before: before.fields, after: after.fields };
};

const owners = [
  {
    fields: bridgeFields,
    says: "Only the GitHub bridge writes issue numbers and the github: mirror.",
  },
  {
    fields: promotionFields,
    says: "Only the promotion script writes it, and it requires human approval.",
  },
];

export const decide: Decide = ({ input, context }) => {
  const call = input?.tool_input ?? {};
  const file = call.file_path ?? "";

  if (!file.includes(`${context.content()}/`) || !/\.md$/i.test(file)) return null;

  const text = context.fileExists(file) ? (context.textOf?.(file) ?? null) : "";
  const fields = compared({ call, text, file });

  if ("refusal" in fields) return fields.refusal;

  const changeOf = (field: string): string | null => {
    const from = filled(fields.before[field]);
    const to = filled(fields.after[field]);

    return isDeepStrictEqual(from, to)
      ? null
      : `Refusing to change ${field} from ${shown(from)} to ${shown(to)}.`;
  };

  for (const owner of owners) {
    for (const field of owner.fields) {
      const change = changeOf(field);

      if (change) return `${change} ${owner.says}`;
    }
  }

  const status = filled(fields.after.status);

  if (/\/decisions\/[^/]+\.md$/.test(file)) {
    return status === null || status === "accepted" || status === "superseded"
      ? null
      : `Refusing to write status: ${shown(status)}. A decision is accepted or superseded, nothing else.`;
  }

  if (!file.includes("/iterations/") || !file.endsWith("/spec.md")) return null;

  const change = changeOf("status");
  const isBorn = filled(fields.before.status) === null && status === "draft";

  if (change === null || isBorn) return null;

  return [
    change,
    "An iteration is promoted by the promotion script, which requires human approval:",
    "  ccgh promote <domain>/<iteration> --to ready",
  ].join("\n");
};
