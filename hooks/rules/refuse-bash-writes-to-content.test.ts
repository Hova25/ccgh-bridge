import { describe, expect, it } from "bun:test";
import { fake } from "../fake-context";
import { decide } from "./refuse-bash-writes-to-content";

const content = "docs/ccgh-bridge";
const run = (command: string) =>
  decide({ input: { tool_input: { command } }, context: fake({ content: () => content }) });

describe("refuse-bash-writes-to-content", () => {
  it("refuses a heredoc into a content file", () => {
    expect(run(`cat > ${content}/harness/fixes/2026-09-14-a.md <<'MD'\ntext\nMD`)).toMatch(
      /redirection/,
    );
  });

  it("refuses an append", () => {
    expect(run(`echo x >> ${content}/harness/guide/conventions.md`)).toMatch(/redirection/);
  });

  it("refuses the content directory written with other capitals", () => {
    const other = "Docs/CCGH-Bridge";

    expect(run(`echo x > ${other}/harness/index.md`)).toMatch(/redirection/);
    expect(run(`echo x | tee ${other}/harness/index.md`)).toMatch(/tee/);
    expect(run(`sed -i s/a/b/ ${other}/harness/index.md`)).toMatch(/in-place/);
    expect(run(`cp a.md ${other}/harness/a.md`)).toMatch(/cp or mv/);
  });

  it("refuses other capitals in a name with accents", () => {
    const decision = decide({
      input: { tool_input: { command: "echo x > études/a.md" } },
      context: fake({ content: () => "Études" }),
    });

    expect(decision).toMatch(/redirection/);
  });

  it("allows perl reading a content file with a library directory, which is -I and not -i", () => {
    expect(run(`perl -Ilib report.pl ${content}/harness/index.md`)).toBeNull();
  });

  it("refuses tee", () => {
    expect(run(`echo x | tee ${content}/harness/index.md`)).toMatch(/tee/);
  });

  it("refuses an in-place sed", () => {
    expect(run(`sed -i '' s/a/b/ ${content}/harness/index.md`)).toMatch(/in-place/);
  });

  it("refuses cp into the content tree", () => {
    expect(run(`cp /tmp/a.md ${content}/harness/fixes/2026-09-14-a.md`)).toMatch(/cp or mv/);
  });

  it("refuses PowerShell cmdlets writing into the content tree", () => {
    expect(run(`Set-Content -Path ${content}/harness/index.md -Value x`)).toMatch(/PowerShell/);
    expect(run(`"x" | Out-File docs\\ccgh-bridge\\harness\\index.md`)).toMatch(/PowerShell/);
    expect(run(`Copy-Item C:\\tmp\\a.md docs\\ccgh-bridge\\harness\\a.md`)).toMatch(/PowerShell/);
    expect(run(`"x" > docs\\ccgh-bridge\\harness\\index.md`)).toMatch(/redirection/);
  });

  it("allows PowerShell reading a content file", () => {
    expect(run(`Get-Content docs\\ccgh-bridge\\harness\\index.md -TotalCount 5`)).toBeNull();
  });

  it("allows reading a content file", () => {
    expect(run(`grep -i status ${content}/harness/index.md`)).toBeNull();
    expect(run(`cat ${content}/harness/index.md | head -5`)).toBeNull();
  });

  it("allows git commands naming content paths", () => {
    expect(run(`git add ${content}`)).toBeNull();
    expect(run(`git checkout HEAD -- ${content}/harness/index.md`)).toBeNull();
    expect(run(`git diff --name-only > /dev/null`)).toBeNull();
  });

  it("allows writing outside the content tree", () => {
    expect(run("cat > apps/development-documentation/src/site/routes.ts <<'TS'\nx\nTS")).toBeNull();
  });

  it.each([
    ["in single quotes", `bun -e 'const at = (n) => "${content}/a.md"; at(1)'`],
    ["in double quotes", `bun -e "const at = (n) => '${content}/a.md'; at(1)"`],
    ["before a template", `bun -e 'const at = (n) => \`${content}/\${n}\`; at(1)'`],
    ["in a heredoc no shell runs", `bun - <<'JS'\nconst at = (n) => "${content}/a.md";\nJS`],
  ])("allows an arrow function that names a content path, %s", (_, command) => {
    expect(run(command)).toBeNull();
  });

  it("allows an arrow function in PowerShell", () => {
    const command = `bun -e 'const at = (n) => "docs\\ccgh-bridge\\a.md"; at(1)'`;
    const input = { tool_name: "PowerShell", tool_input: { command } };

    expect(decide({ input, context: fake({ content: () => content }) })).toBeNull();
  });

  // Outside quotes a shell reads `a=>file` as the word `a=`, then a write to the file.
  it.each([
    ["stuck to a word", `echo a=>${content}/a.md`],
    ["standing alone", `echo a => "${content}/a.md"`],
    ["that appends", `echo a=>>${content}/a.md`],
    ["after an escaped quote", `echo \\"a=>${content}/a.md`],
    ["in text a shell runs", `bash -c 'echo a=>${content}/a.md'`],
    ["in a substitution", `echo "$(echo a=>${content}/a.md)"`],
    ["in a heredoc a shell runs", `bash <<'SH'\necho a=>${content}/a.md\nSH`],
    ["beside an arrow function", `bun -e '() => "${content}/a.md"' > ${content}/a.md`],
  ])("refuses an arrow that writes, %s", (_, command) => {
    expect(run(command)).toMatch(/redirection/);
  });

  it("follows the content root a repository configures, not one written into the rule", () => {
    const decision = decide({
      input: { tool_input: { command: "echo x >> elsewhere/engine/index.md" } },
      context: fake({ content: () => "elsewhere" }),
    });

    expect(decision).toMatch(/redirection/);
  });
});
