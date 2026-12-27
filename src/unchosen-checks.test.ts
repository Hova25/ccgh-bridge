import { describe, expect, it } from "bun:test";
import { uncheckedNotice } from "./unchosen-checks";

describe("uncheckedNotice", () => {
  it("says what to write when nobody has chosen the checks", () => {
    const notice = uncheckedNotice({ settings: {} });

    expect(notice).toContain("check is missing from ccgh.json");
    expect(notice).toContain('"check": [] for none, on purpose');
  });

  // A repository may have a CI of its own, and init is what copies the commands into the workflow.
  it("speaks for ccgh alone, and names the command that brings the checks to pull requests", () => {
    const notice = uncheckedNotice({ settings: {} });

    expect(notice).toContain("ccgh runs none of this project's checks");
    expect(notice).toContain("run ccgh init again");
  });

  it("says nothing once they are chosen, none included", () => {
    expect(uncheckedNotice({ settings: { check: [] } })).toBeNull();
    expect(uncheckedNotice({ settings: { check: ["bun run lint"] } })).toBeNull();
  });
});
