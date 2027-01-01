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

describe("refuse-bash-writes-to-content, by the file a command writes", () => {
  const doc = `${content}/notes.md`;
  const ask = ({ tool, command }: { tool: string; command: string }) =>
    decide({
      input: { tool_name: tool, tool_input: { command } },
      context: fake({ content: () => content }),
    });
  const bash = (command: string) => ask({ tool: "Bash", command });
  const powerShell = (command: string) => ask({ tool: "PowerShell", command });

  it.each([
    ["sed, its option last", `sed 's/draft/shipped/' ${doc} -i`],
    ["sed, its option in a cluster", `sed -Ei 's/draft/shipped/' ${doc}`],
    ["sed, with a suffix", `sed -n -i.bak 's/a/b/p' ${doc}`],
    ["sed, the long option", `sed --in-place=.bak 's/a/b/' ${doc}`],
    ["sed, several expressions", `sed -i 's/a/b/;s/c/d/' ${doc}`],
    ["sed, a script with a pipe and an ampersand", `sed -i 's|a|&b|' ${doc}`],
    ["sed, scripts given by option", `sed -i -e 's/a/b/' --expression 's/c/d/' ${doc}`],
    ["sed on macOS", `sed -i '' 's/a/b/;s/c/d/' ${doc}`],
    ["sed, one file among several", `sed -i 's/a/b/' other.md ${doc} last.md`],
    ["sed, an escaped quote in the script", `sed -i $'s/it\\'s/x/' ${doc}`],
    ["sed, by its path", `/usr/bin/sed -Ei 's/a/b/' "$PWD/${doc}"`],
    ["sed, before a redirection", `sed -Ei 's/a/b/' ${doc} 2>/dev/null`],
    ["perl, -pi", `perl -pi -e 's/draft/shipped/' ${doc}`],
    ["perl, -0pi", `perl -0777pi -e 's/a/b/;' ${doc}`],
    ["perl, after a module", `perl -MList::Util -i.bak -pe 's/a/b/' ${doc}`],
    ["perl, a program that starts like a redirection", `perl -i -pe '<>;' ${doc}`],
    ["ruby", `ruby -pi -e 'gsub(/a/, "b")' ${doc}`],
    ["awk", `awk -i inplace '{ gsub(/a/, "b") } 1' ${doc}`],
    ["gawk, the long option", `gawk --include=inplace -v x=1 '{ print }' ${doc}`],
    ["in a shell", `bash -c "sed -Ei 's/a/b/' ${doc}"`],
    ["after other commands", `cd x && git status; sudo sed -Ei 's/a/b/' ${doc}`],
    ["in a loop", `for n in 1 2; do sed -Ei 's/a/b/' ${doc}; done`],
    ["by find", `find . -name x -exec sed -Ei 's/a/b/' ${doc} \\;`],
    ["in a substitution between quotes", `x="$(sed -Ei "s/a b/c/" "${doc}")"`],
  ])("refuses an in-place edit of a content file: %s", (_, command) => {
    expect(bash(command)).toMatch(/with an in-place edit/);
  });

  it.each([
    ["tee, after another file", `echo x | tee other.md ${doc}`, /with tee/],
    ["tee, the long option", `echo x | tee --append ${doc}`, /with tee/],
    ["dd", `echo x | dd bs=1 of=${doc}`, /with dd/],
    ["cp, into the directory itself", `cp a.md ${content}`, /with cp or mv/],
    ["cp, the directory given first", `cp -t ${content} a.md`, /with cp or mv/],
    ["cp, the directory in a long option", `cp --target-directory=${content} a.md`, /cp or mv/],
    ["cp, past an alias", `\\cp -f a.md ${doc}`, /with cp or mv/],
    ["mv, into the content", `mv a.md ${doc}`, /with cp or mv/],
    ["mv, out of the content", `mv ${doc} a.md`, /with cp or mv/],
    ["git mv", `git mv ${doc} ${content}/other.md`, /with cp or mv/],
    ["a cp another program runs", `docker cp box:/a.md ${doc}`, /with cp or mv/],
    ["a copy by find", `find . -name a.md -exec cp {} ${content} \\;`, /with cp or mv/],
    ["a program given as text", `python -c "import os; os.system('cp a.md ${doc}')"`, /cp or mv/],
    ["a program in a heredoc", `python - <<'PY'\nos.system('cp a.md ${doc}')\nPY`, /cp or mv/],
    [
      "PowerShell from Bash",
      `pwsh -Command 'Copy-Item a.md docs\\ccgh-bridge\\a.md'`,
      /PowerShell/,
    ],
  ])("refuses another write to the content: %s", (_, command, reason) => {
    expect(bash(command)).toMatch(reason);
  });

  it.each([
    ["sed, in its script", `sed -i 's#OLD#${doc}#' /tmp/try.sh`],
    ["sed on macOS, in its script", `sed -i '' 's#OLD#${doc}#' /tmp/try.sh`],
    ["sed, in a script given by option", `sed -i -e 's#OLD#${doc}#' /tmp/try.sh`],
    ["sed, that only prints", `sed -n '/-i/p' ${doc}`],
    ["sed, a file it reads its script from", `sed -i -f ${content}/rules.sed /tmp/try.sh`],
    ["perl, in its program", `perl -i -pe 's#OLD#${doc}#' /tmp/try.sh`],
    ["perl, that only prints", `perl -ne 'print if /-i/' ${doc}`],
    ["awk, that only prints", `awk -F: '/-i inplace/ { print $1 }' ${doc}`],
    ["cp, out of the content", `cp ${doc} /tmp/copy.md`],
    ["cp, out of it into a directory given first", `cp -t /tmp ${doc}`],
    ["cp, a directory named alike", `cp a.md ${content}-old`],
    ["tee, fed from it", `tee /tmp/copy.md < ${doc}`],
    ["dd, out of the content", `dd if=${doc} of=/tmp/copy.md`],
    ["find, out of the content", `find ${content} -name '*.md' -exec cp {} /tmp \\;`],
    ["echo", `echo "tee ${doc}"`],
    ["grep", `grep -rn 'sed -i x ${doc}' hooks`],
    ["grep, for a name", `grep -rn cp ${content}`],
    ["grep, for a name, by find", `find ${content} -name '*.md' -exec grep -l cp {} +`],
    ["a script named like a cmdlet", `ls ${content} && npm run copy`],
    ["a commit message", `git commit -m "Refuse cp a.md ${doc}"`],
    ["a comment", `ls # cp a.md ${doc}`],
    ["a script being written", `cat > /tmp/try.sh <<'SH'\nsed -i s/a/b/ ${doc}\nSH`],
  ])("allows a content path that is read or quoted: %s", (_, command) => {
    expect(bash(command)).toBeNull();
  });

  // What the command will write is known only once it runs, so the content it names may be it.
  it.each([
    ["a variable", `f=${doc}; sed -i 's/a/b/' "$f"`],
    ["a loop", `for f in ${content}/*.md; do sed -Ei 's/a/b/' "$f"; done`],
    ["find", `find ${content} -name '*.md' -exec sed -i 's/a/b/' {} +`],
    ["a shell find runs", `find ${content} -exec sh -c 'sed -i s/a/b/ "$1"' _ {} \\;`],
    ["xargs", `grep -rl draft ${content} | xargs sed -i 's/a/b/'`],
    ["xargs, with a mark of its own", `ls ${content} | xargs -I % sed -i 's/a/b/' %`],
    ["xargs, which moves", `ls ${content}/*.md | xargs mv -t /tmp`],
    ["a substitution", `cp a.md "$(dirname ${doc})"`],
    ["more levels than it reads", `${"echo $(".repeat(12)}cp a.md ${doc}${")".repeat(12)}`],
  ])("refuses a file it cannot read when the content is named: %s", (_, command) => {
    expect(bash(command)).toMatch(/cannot tell which file/);
  });

  it.each([
    ["a variable", `sed -i 's/a/b/' "$f"`],
    ["find", `find src -name '*.ts' -exec sed -i 's/a/b/' {} +`],
    ["xargs", `grep -rl draft src | xargs sed -i 's/a/b/'`],
    ["a variable in the script alone", `sed -i "s#$OLD#${doc}#" /tmp/try.sh`],
    ["xargs, which copies out", `ls ${content}/*.md | xargs -I % cp % /tmp`],
  ])("allows a file it cannot read, or the content it only reads: %s", (_, command) => {
    expect(bash(command)).toBeNull();
  });

  it.each([
    ["the path after the value", `Set-Content -Value x -Path docs\\ccgh-bridge\\a.md`],
    ["a shortened parameter", `Copy-Item a.md -Dest docs\\ccgh-bridge`],
    ["a parameter with a colon", `Out-File -FilePath:docs\\ccgh-bridge\\a.md -InputObject x`],
    ["a name apart from its directory", `New-Item -Path docs\\ccgh-bridge -Name a.md`],
    ["on the next line", `Copy-Item a.md \`\n  docs\\ccgh-bridge\\a.md`],
    ["after an escaped quote", `Set-Content -Value "a \`"b\`" c" -Path docs\\ccgh-bridge\\a.md`],
    ["in a block", `if ($x) { Copy-Item a.md docs\\ccgh-bridge\\a.md } else { $null }`],
    ["in a block, without a blank", `1..2 | % {Copy-Item a.md docs\\ccgh-bridge\\a.md}`],
    ["an answer kept", `$file = New-Item docs\\ccgh-bridge\\a.md`],
    ["several sources", `Copy-Item a.md, b.md docs\\ccgh-bridge`],
    ["a move out of the content", `Move-Item docs\\ccgh-bridge\\a.md C:\\tmp`],
    [
      "a move out of it, by parameter",
      `Move-Item -Destination C:\\tmp -Path docs\\ccgh-bridge\\a.md`,
    ],
    ["several sources of a move", `Move-Item a.md, docs\\ccgh-bridge\\b.md C:\\tmp`],
  ])("refuses a PowerShell cmdlet that writes to the content: %s", (_, command) => {
    expect(powerShell(command)).toMatch(/with a PowerShell cmdlet/);
  });

  it("refuses cp and mv, which PowerShell reads as its own", () => {
    expect(powerShell(`cp -Destination docs\\ccgh-bridge a.md`)).toMatch(/with cp or mv/);
    expect(powerShell(`mv docs\\ccgh-bridge\\a.md C:\\tmp`)).toMatch(/with cp or mv/);
    expect(powerShell(`cp docs\\ccgh-bridge\\a.md C:\\tmp`)).toBeNull();
  });

  it.each([
    ["copied out", `Copy-Item docs\\ccgh-bridge\\a.md C:\\tmp\\a.md`],
    ["copied out, by parameter", `Copy-Item -Destination C:\\tmp -Path docs\\ccgh-bridge\\a.md`],
    ["in the value written", `Set-Content C:\\tmp\\a.txt "see docs\\ccgh-bridge\\a.md"`],
    ["in the value written, by parameter", `Add-Content -Value docs\\ccgh-bridge\\ -Path a.txt`],
    ["read into a file", `Set-Content -Path a.txt -Value (Get-Content docs\\ccgh-bridge\\a.md)`],
    ["searched", `Select-String -Pattern Copy-Item docs\\ccgh-bridge\\a.md`],
  ])("allows PowerShell to read a content file: %s", (_, command) => {
    expect(powerShell(command)).toBeNull();
  });

  it.each([
    ["a loop", `Get-ChildItem docs\\ccgh-bridge | ForEach-Object { Set-Content $_ x }`],
    ["the pipeline", `Get-ChildItem docs\\ccgh-bridge | Set-Content -Value x`],
    ["the pipeline of a move", `Get-ChildItem docs\\ccgh-bridge | Move-Item -Destination C:\\tmp`],
    ["an expression", `Set-Content -Path (Join-Path docs\\ccgh-bridge a.md) -Value x`],
  ])("refuses a file PowerShell alone knows when the content is named: %s", (_, command) => {
    expect(powerShell(command)).toMatch(/cannot tell which file/);
  });
});
