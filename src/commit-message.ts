import { DATED_NAME, SLUG } from "./model/schemas";

export const commitTypes = [
  "build",
  "chore",
  "ci",
  "docs",
  "feat",
  "fix",
  "perf",
  "refactor",
  "revert",
  "style",
  "test",
];
export const titleLimit = 72;

export type Given = {
  message: string;
  // The content directory, relative to the repository root, as are the files below.
  content: string;
  // The files the commit changes, or null when the caller cannot tell.
  changed: string[] | null;
  exists: (file: string) => boolean;
};

const shape = /^([A-Za-z]+)(?:\(([^()]*)\))?!?: (.*)$/;
const domainName = new RegExp(`^${SLUG}$`);
const reference = new RegExp(`^(${DATED_NAME})(?:/(\\d+-${SLUG}))?$`);
const promotion = new RegExp(`^docs\\((${SLUG})\\): (?:validate|launch) (${DATED_NAME})$`);
// What `git revert` writes by itself, and what it writes when a revert is reverted.
const reverted = /^(?:Revert|Reapply) ".*"\n\n(?:.*\n)*?This reverts commit [0-9a-f]{40,64}\b/;
const trailer = /^(?:[A-Za-z0-9-]+\s*:(?!\/\/)|\(cherry picked from commit )/;
const recordLine = /^record\s*:\s*(.*)$/i;

const tidy = (message: string): string => message.replaceAll("\r\n", "\n").trim();

// git reads trailers in the last paragraph, and never in the title's.
const partsOf = (message: string) => {
  const [first = "", ...rest] = tidy(message).split(/\n(?:[ \t]*\n)+/);
  const last = (rest.at(-1) ?? "").split("\n");
  const closed =
    trailer.test(last[0] ?? "") && last.every((line) => trailer.test(line) || /^\s/.test(line));

  return {
    title: first.split("\n")[0] ?? "",
    runsOn: first.includes("\n"),
    description: closed ? rest.slice(0, -1) : rest,
    trailers: closed ? last : [],
  };
};

// As git adds the value of `--trailer`, which may separate the name with an equals sign.
export const withTrailers = ({
  message,
  trailers,
}: {
  message: string;
  trailers: string[];
}): string => {
  if (trailers.length === 0) return message;

  const lines = trailers.map((value) => value.replace(/^([A-Za-z0-9-]+)\s*[=:]\s*/, "$1: "));
  const gap = partsOf(message).trailers.length > 0 ? "\n" : "\n\n";

  return `${tidy(message)}${gap}${lines.join("\n")}`;
};

const titleFaults = ({ title, runsOn }: { title: string; runsOn: boolean }): string[] => {
  const read = shape.exec(title);
  const faults: string[] = [];
  const length = [...title].length;

  if (read) {
    const [, type = "", , subject = ""] = read;

    if (!commitTypes.includes(type)) {
      faults.push(`\`${type}\` is not a type; use one of ${commitTypes.join(", ")}.`);
    }
    if (subject.trim() === "") faults.push("The title says nothing after the colon.");
    if (/^\p{Lu}/u.test(subject)) faults.push("The title takes no capital after the colon.");
    if (subject.endsWith(".")) faults.push("The title ends with a period; remove it.");
  } else {
    faults.push(`The title is not \`<type>(<domain>): <subject>\`: ${JSON.stringify(title)}.`);
  }

  if (length > titleLimit) {
    faults.push(`The title holds ${length} characters; ${titleLimit} is the most.`);
  }
  if (runsOn) faults.push("The line after the title is not blank, so git reads it as the title.");

  return faults;
};

const domainFaults = ({
  domain,
  content,
  exists,
}: Pick<Given, "content" | "exists"> & { domain: string | undefined }): string[] => {
  if (!domain) return ["The title names no domain between parentheses."];
  if (domainName.test(domain) && exists(`${content}/${domain}`)) return [];

  return [`\`${domain}\` is not a domain: there is no ${content}/${domain}.`];
};

const recordFile = ({ value, folder }: { value: string; folder: string }): string[] => {
  const [, dated, task] = reference.exec(value) ?? [];

  if (!dated) return [];
  if (task) return [`${folder}/iterations/${dated}/tasks/${task}.md`];

  return [`${folder}/fixes/${dated}.md`, `${folder}/iterations/${dated}/spec.md`];
};

const recordFaults = ({
  message,
  trailers,
  folder,
  exists,
}: {
  message: string;
  trailers: string[];
  // Null when the title names no domain to look under.
  folder: string | null;
  exists: Given["exists"];
}): string[] => {
  const values = trailers.flatMap((line) => recordLine.exec(line)?.[1]?.trim() ?? []);

  if (values.length === 0) {
    return message.split("\n").some((line) => recordLine.test(line))
      ? [
          "git does not read the `Record:` line: put it in the last paragraph, with the other trailers such as `Co-Authored-By:` and no blank line between them.",
        ]
      : ["No `Record:` line names the fix, the iteration or the task this commit belongs to."];
  }

  if (!folder) return [];

  return values
    .filter((value) => !recordFile({ value, folder }).some(exists))
    .map((value) => `\`Record: ${value}\` names no fix, iteration or task of ${folder}.`);
};

// A decision or the page of a domain belongs to no record.
const belongsToNone = ({ content, changed }: Pick<Given, "content" | "changed">): boolean =>
  changed !== null &&
  changed.length > 0 &&
  changed.every((file) => {
    const [, folder] = file.startsWith(`${content}/`)
      ? file.slice(content.length + 1).split("/")
      : ["", "fixes"];

    return folder !== "fixes" && folder !== "iterations";
  });

// Every fault, in the words shown to whoever wrote the message; none when it follows the format.
export const faultsOf = ({ message, content, changed, exists }: Given): string[] => {
  const { title, runsOn, description, trailers } = partsOf(message);
  const [, promoted, iteration] = promotion.exec(title) ?? [];

  if (promoted && exists(`${content}/${promoted}/iterations/${iteration}/spec.md`)) return [];
  if (reverted.test(tidy(message))) return [];

  const domain = shape.exec(title)?.[2];
  const unknown = shape.test(title) ? domainFaults({ domain, content, exists }) : [];
  const folder = domain && unknown.length === 0 ? `${content}/${domain}` : null;

  return [
    ...titleFaults({ title, runsOn }),
    ...unknown,
    ...(description.length === 0 ? ["No description says why the change was made."] : []),
    ...(belongsToNone({ content, changed })
      ? []
      : recordFaults({ message, trailers, folder, exists })),
  ];
};

export const commitFormat = [
  "<type>(<domain>): <subject, in the imperative>",
  "",
  "<Why the change was made.>",
  "",
  "Record: <fix>, <iteration> or <iteration>/<task>",
].join("\n");
