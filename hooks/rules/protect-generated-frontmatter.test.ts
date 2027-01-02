import { describe, expect, it } from "bun:test";
import { fake } from "../fake-context";
import { decide } from "./protect-generated-frontmatter";

const content = "docs/ccgh-bridge";
const spec = `${content}/harness/iterations/2026-09-13-1529-bootstrap/spec.md`;
const task = `${content}/harness/iterations/2026-09-13-1529-bootstrap/tasks/01-a.md`;
const decision = `${content}/github-bridge/decisions/004-what-the-first-green-run-revealed.md`;

const frontMatter = (fields: string) => `---\n${fields}\n---\n\n# Title\n`;

type World = { file: string; exists?: boolean; before?: string | null };

// The file as the disk has it, which is what a write is compared with.
const world = ({ exists = true, before = frontMatter("title: A") }: World) =>
  fake({ fileExists: () => exists, textOf: () => before, content: () => content });

const write = ({ text, ...on }: World & { text: string }) =>
  decide({ input: { tool_input: { file_path: on.file, content: text } }, context: world(on) });

const edit = ({ from, to, all, ...on }: World & { from: string; to: string; all?: boolean }) =>
  decide({
    input: {
      tool_input: { file_path: on.file, old_string: from, new_string: to, replace_all: all },
    },
    context: world(on),
  });

describe("protect-generated-frontmatter", () => {
  it("ignores a file outside the content tree", () => {
    expect(write({ file: "README.md", text: frontMatter("status: shipped") })).toBeNull();
  });

  it("allows a new specification to be born draft", () => {
    expect(write({ file: spec, text: frontMatter("status: draft"), exists: false })).toBeNull();
  });

  it("refuses to promote a specification by hand", () => {
    expect(write({ file: spec, text: frontMatter("status: ready") })).toMatch(/promotion script/);
    expect(
      write({
        file: spec,
        before: frontMatter("status: ready"),
        text: frontMatter("status: draft"),
      }),
    ).toMatch(/promotion script/);
  });

  it("lets a specification be written again with the status it has", () => {
    for (const status of ["draft", "ready", "active"]) {
      const before = frontMatter(`status: ${status}`);

      expect(write({ file: spec, before, text: `${before}\nMore.\n` }), status).toBeNull();
    }
  });

  it("lets a decision record carry the status its schema requires", () => {
    expect(
      write({ file: decision, text: frontMatter("status: accepted"), exists: false }),
    ).toBeNull();
    expect(write({ file: decision, text: frontMatter("status: superseded") })).toBeNull();
  });

  it("still refuses the bridge's fields everywhere", () => {
    expect(write({ file: task, text: frontMatter("issue: 42") })).toMatch(/GitHub bridge/);
    expect(write({ file: decision, text: frontMatter("pr: 12") })).toMatch(/GitHub bridge/);
  });

  it("accepts the null scaffolding of a fresh task", () => {
    expect(
      write({
        file: task,
        text: frontMatter("issue: null\ngithub:\n  state: null\n  pr: null"),
        exists: false,
      }),
    ).toBeNull();
  });

  const draft = frontMatter("title: A\nstatus: draft\ndepends_on: []");
  const mirrored = frontMatter(
    "title: A\norder: 1\nissue: 12\ngithub:\n  state: open\n  pr: null\n  synced_at: '2027-01-01T10:00:00.000Z'",
  );
  const promoted = frontMatter("status: ready\nvalidated_by: someone\nlaunched_tasks: []");

  it("judges what an edit leaves, not the words it is given", () => {
    const on = { file: spec, before: draft };

    expect(
      edit({
        ...on,
        from: "status: draft\ndepends_on: []",
        to: "status: draft\ndepends_on:\n  - a/2026-01-01-0900-b",
      }),
    ).toBeNull();
    expect(edit({ ...on, from: "draft", to: "ready" })).toMatch(/promotion script/);
    expect(edit({ ...on, from: "draft", to: "ready", all: true })).toMatch(/promotion script/);
    expect(edit({ ...on, from: "# Title", to: "# Another" })).toBeNull();
    expect(edit({ file: task, before: mirrored, from: "12", to: "99" })).toMatch(/GitHub bridge/);
  });

  it("leaves alone a generated name in the body", () => {
    const code = 'const sent = {\n  state: "sent",\n  pr: 3,\n};\nstatus: ready\n';

    for (const file of [task, spec]) {
      const before = file === task ? mirrored : draft;

      expect(edit({ file, before, from: "# Title", to: code }), file).toBeNull();
      expect(write({ file, before, text: `${before}${code}` }), file).toBeNull();
      expect(write({ file, exists: false, text: `# No front matter\n${code}` }), file).toBeNull();
    }
  });

  it("lets a generated field be written again as it is, however it is written", () => {
    const text = mirrored
      .replace("issue: 12", '"issue": 12')
      .replace("'2027-01-01T10:00:00.000Z'", "2027-01-01T10:00:00.000Z")
      .replace("\n  pr: null", "");

    expect(write({ file: task, before: mirrored, text })).toBeNull();
    expect(write({ file: task, before: mirrored.replaceAll("\n", "\r\n"), text })).toBeNull();
    expect(write({ file: spec, before: promoted, text: `${promoted}\nMore.\n` })).toBeNull();
  });

  it.each([
    { field: "issue", from: "issue: 12\n", to: "" },
    { field: "issue", from: "issue: 12", to: "issue: null" },
    { field: "issue", from: "---\ntitle", to: "title" },
    { field: "github", from: "  state: open", to: "  state: closed" },
    { field: "github", from: "  state: open\n", to: "" },
  ])("refuses to change $field by $from -> $to", ({ field, from, to }) => {
    const said = edit({ file: task, before: mirrored, from, to });

    expect(said).toMatch(/GitHub bridge/);
    expect(said).toContain(`Refusing to change ${field} `);
  });

  it("refuses to erase what a promotion wrote", () => {
    const on = { file: spec, before: promoted };

    expect(edit({ ...on, from: "validated_by: someone\n", to: "" })).toMatch(/promotion script/);
    expect(edit({ ...on, from: "status: ready\n", to: "" })).toMatch(/promotion script/);
  });

  it("reads a field as ccgh does, whatever its spelling", () => {
    const quoted = draft.replace("status: draft", '"status": ready');
    const flow = frontMatter("issue: null\ngithub: { state: closed, pr: 3 }");

    expect(write({ file: spec, before: draft, text: quoted })).toMatch(/promotion script/);
    expect(write({ file: spec, exists: false, text: quoted })).toMatch(/promotion script/);
    expect(write({ file: task, text: flow })).toMatch(/GitHub bridge/);
    expect(write({ file: task, exists: false, text: flow })).toMatch(/GitHub bridge/);
  });

  it("refuses what it cannot compare", () => {
    const broken = "---\ntitle: a: b\n---\n";

    expect(write({ file: task, before: null, text: mirrored })).toMatch(/cannot be read/);
    expect(write({ file: task, before: broken, text: mirrored })).toMatch(/cannot be read/);
    expect(write({ file: task, exists: false, text: broken })).toMatch(/cannot be read/);
    expect(write({ file: task, exists: false, text: "---\n- a\n---\n" })).toMatch(/cannot be read/);
    expect(edit({ file: task, before: mirrored, from: "absent", to: "x" })).toMatch(
      /is not in the file/,
    );
  });

  it("reads the front matter of Markdown alone", () => {
    const file = `${content}/harness/data.yaml`;

    expect(write({ file, exists: false, text: "---\nstate: open\n" })).toBeNull();
  });
});
