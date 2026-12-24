// Windows has no error of its own for a program an application control policy refuses: Bun and
// Node answer with the one they keep for what they cannot name, and a damaged file gets the same.
const unnamed = /^E?UNKNOWN$/;
const code = /^\s*code: ["'](E?UNKNOWN)["']/m;
const started = /^\s*syscall: (["'])spawn(?:Sync)? (.+)\1,?\r?$/m;
// `bun run` names nothing, but prints the command it starts on the line before.
const scripted = /^\$ (.+?)\r?\nbun: unknown error/m;

const explain = (program: string): string =>
  `Windows did not start ${program}. Smart App Control, or another application control policy, refuses an unsigned program it does not know yet; leave it on. Event Viewer lists each refusal, under Microsoft > Windows > CodeIntegrity > Operational. When this one is there: a script that names a tool alone starts a launcher of node_modules/.bin, so start the tool by the path of its own entry; if that is what was refused, go back to the version that started. When it is not there, the file is damaged: install the dependencies again.`;

export const refusalOf = ({
  code: given,
  program,
  platform = process.platform,
}: {
  code: string | undefined;
  program: string;
  platform?: NodeJS.Platform;
}): string | null => (platform === "win32" && unnamed.test(given ?? "") ? explain(program) : null);

// Reads what a tool printed when the program behind it did not start: a tool written in
// JavaScript, as Biome's command is, dies with that error and says nothing a reader can use.
export const refusalIn = ({
  report,
  platform = process.platform,
}: {
  report: string;
  platform?: NodeJS.Platform;
}): string | null => {
  if (platform !== "win32") return null;

  const program = code.test(report) ? started.exec(report)?.[2] : undefined;

  if (program) return explain(program.replaceAll("\\\\", "\\"));

  const command = scripted.exec(report)?.[1];

  return command ? explain(`a program of \`${command}\``) : null;
};
