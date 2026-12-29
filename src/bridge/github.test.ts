import { describe, expect, it } from "bun:test";
import { createGitHubClient } from "./github";

describe("createGitHubClient", () => {
  it("exposes exactly the operations the bridge needs", () => {
    const client = createGitHubClient({ token: "t", owner: "o", repo: "r" });

    expect(Object.keys(client).sort()).toEqual([
      "account",
      "addLabel",
      "closeIssue",
      "comment",
      "createIssue",
      "createMilestone",
      "ensureLabel",
      "filesOf",
      "issueHistory",
      "listBodies",
      "pullRequestForBranch",
      "pullRequests",
      "readState",
      "reopenIssue",
      "updateBody",
    ]);
  });

  it("refuses to build without a token", () => {
    expect(() => createGitHubClient({ token: "", owner: "o", repo: "r" })).toThrow(/token/);
  });
});
