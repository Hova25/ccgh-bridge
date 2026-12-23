import { describe, expect, it } from "bun:test";
import { commitToIterationBranch } from "./iteration-branch";

// git diff of the ship branch as git 2.43 to 2.47 answer it, measured on 2.47.3: --name-only
// lists a file whatever -I says, while --quiet exits 1 only for a change -I does not ignore, the
// way execFileSync reports it.
const compared = ({ args, shipDiffers }: { args: string[]; shipDiffers: boolean }): string => {
  const files = args.slice(args.indexOf("--") + 1);

  if (args.includes("--name-only")) return files.join("\n");

  if (args.includes("--quiet") && shipDiffers) {
    throw Object.assign(new Error("Command failed: git diff --quiet"), { status: 1 });
  }

  return "";
};

const recorder = ({
  staged = "a/spec.md",
  branchAlive = true,
  openPullRequest = false,
  written = ["a/spec.md", "a/tasks/01-a.md"],
  shipDiffers = false,
}: {
  staged?: string;
  branchAlive?: boolean;
  openPullRequest?: boolean;
  written?: string[];
  shipDiffers?: boolean;
} = {}) => {
  const commands: string[] = [];

  return {
    commands,
    joined: () => commands.join("\n"),
    run: ({ command, args }: { command: string; args: string[] }): string => {
      commands.push([command, ...args].join(" "));

      if (args[0] === "ls-remote") return branchAlive ? "abc123\trefs/heads/x" : "";
      if (command === "gh" && args[1] === "list") return openPullRequest ? '[{"number":9}]' : "[]";
      if (args[0] === "diff" && args.includes("FETCH_HEAD")) return compared({ args, shipDiffers });

      return args[0] === "diff" ? staged : "";
    },
    apply: async () => {
      commands.push("apply");
      return written;
    },
  };
};

const call = ({
  recorded,
  message = "Mirror issue numbers",
  shipping = false,
  base,
}: {
  recorded: Pick<ReturnType<typeof recorder>, "run" | "apply">;
  message?: string;
  shipping?: boolean;
  base?: string;
}) =>
  commitToIterationBranch({
    reference: "harness/2026-09-13-1529-bootstrap",
    apply: recorded.apply,
    message,
    shipping,
    base,
    run: recorded.run,
  });

const position = ({ log, needle }: { log: string; needle: string }): number => {
  const at = log.indexOf(needle);
  if (at === -1) throw new Error(`${needle} was never run`);
  return at;
};

describe("commitToIterationBranch", () => {
  it("starts from and targets the base when the iteration branch is gone", async () => {
    const recorded = recorder({ branchAlive: false });

    await call({ recorded, base: "trunk" });

    const log = recorded.joined();

    expect(log).toContain("git fetch origin trunk");
    expect(log).toMatch(/gh pr create --base trunk --head bot\/ship\//);
    expect(log).toContain("lands the change on trunk");
    expect(log).not.toMatch(/\bmain\b/);
  });

  it("stands on the iteration branch before anything is written", async () => {
    const recorded = recorder();

    expect(await call({ recorded })).toEqual({
      branch: "harness/2026-09-13-1529-bootstrap",
      committed: true,
    });

    const log = recorded.joined();
    const order = [
      "git fetch origin harness/2026-09-13-1529-bootstrap",
      "git checkout --detach FETCH_HEAD",
      "apply",
      "git add a/spec.md a/tasks/01-a.md",
      "git commit",
      "git push origin HEAD:refs/heads/harness/2026-09-13-1529-bootstrap",
    ].map((step) => position({ log, needle: step }));

    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("never rebases", async () => {
    const recorded = recorder();

    await call({ recorded });

    expect(recorded.joined()).not.toMatch(/git rebase/);
  });

  it("commits nothing when apply changes nothing", async () => {
    const recorded = recorder({ staged: "" });

    expect(await call({ recorded })).toEqual({
      branch: "harness/2026-09-13-1529-bootstrap",
      committed: false,
    });
    expect(recorded.joined()).not.toMatch(/git commit/);
    expect(recorded.joined()).not.toMatch(/git push/);
  });

  it("commits nothing when apply returns no file", async () => {
    const recorded = recorder({ written: [] });

    expect(await call({ recorded })).toEqual({
      branch: "harness/2026-09-13-1529-bootstrap",
      committed: false,
    });
    expect(recorded.joined()).not.toMatch(/git add/);
  });

  it("stands on main and opens a pull request when the iteration branch is gone", async () => {
    const recorded = recorder({ branchAlive: false });

    expect(await call({ recorded, message: "Ship harness/2026-09-13-1529-bootstrap" })).toEqual({
      branch: "bot/ship/harness/2026-09-13-1529-bootstrap",
      committed: true,
    });

    const log = recorded.joined();

    expect(position({ log, needle: "git fetch origin main" })).toBeLessThan(
      position({ log, needle: "apply" }),
    );
    expect(log).toMatch(
      /git push --force origin HEAD:refs\/heads\/bot\/ship\/harness\/2026-09-13-1529-bootstrap/,
    );
    expect(log).toMatch(
      /gh pr create --base main --head bot\/ship\/harness\/2026-09-13-1529-bootstrap --label harness/,
    );
  });

  it("does not open a second pull request for the same ship branch", async () => {
    const recorded = recorder({ branchAlive: false, openPullRequest: true });

    await call({ recorded, message: "Ship harness/2026-09-13-1529-bootstrap" });

    expect(recorded.joined()).not.toMatch(/gh pr create/);
  });

  // Each run stamps synced_at anew, so without this every sync and reconcile force-pushed an
  // identical commit onto a ship pull request someone was about to merge, moving its head.
  it("leaves an open ship pull request alone when only synced_at would change", async () => {
    const recorded = recorder({ branchAlive: false, openPullRequest: true, shipDiffers: false });

    expect(await call({ recorded, message: "Ship harness/2026-09-13-1529-bootstrap" })).toEqual({
      branch: "bot/ship/harness/2026-09-13-1529-bootstrap",
      committed: false,
    });

    const log = recorded.joined();

    expect(log).toContain("git fetch origin bot/ship/harness/2026-09-13-1529-bootstrap");
    expect(log).toContain("-I ^ *synced_at: FETCH_HEAD HEAD -- a/spec.md a/tasks/01-a.md");
    expect(log).not.toMatch(/git push/);
    expect(log).not.toMatch(/gh pr create/);
  });

  it("still pushes a real change onto an open ship pull request", async () => {
    const recorded = recorder({ branchAlive: false, openPullRequest: true, shipDiffers: true });

    expect(await call({ recorded, message: "Ship harness/2026-09-13-1529-bootstrap" })).toEqual({
      branch: "bot/ship/harness/2026-09-13-1529-bootstrap",
      committed: true,
    });

    const log = recorded.joined();

    expect(position({ log, needle: "FETCH_HEAD HEAD" })).toBeLessThan(
      position({ log, needle: "git push --force origin HEAD:refs/heads/bot/ship/" }),
    );
    expect(log).not.toMatch(/gh pr create/);
  });

  it("stops rather than pushes when the comparison itself fails", async () => {
    const recorded = recorder({ branchAlive: false, openPullRequest: true });
    const broken = (input: { command: string; args: string[] }): string => {
      if (input.args[0] === "diff" && input.args.includes("FETCH_HEAD")) {
        throw Object.assign(new Error("fatal: bad object FETCH_HEAD"), { status: 128 });
      }

      return recorded.run(input);
    };

    await expect(
      call({
        recorded: { run: broken, apply: recorded.apply },
        message: "Ship harness/2026-09-13-1529-bootstrap",
      }),
    ).rejects.toThrow(/bad object FETCH_HEAD/);
    expect(recorded.joined()).not.toMatch(/git push/);
  });

  // Reading `.status` through a cast threw a TypeError of its own here, hiding what failed.
  it("passes on what the comparison threw, even when it is not an Error", async () => {
    const recorded = recorder({ branchAlive: false, openPullRequest: true });
    const broken = (input: { command: string; args: string[] }): string => {
      if (input.args[0] === "diff" && input.args.includes("FETCH_HEAD")) throw null;

      return recorded.run(input);
    };
    const thrown = await call({
      recorded: { run: broken, apply: recorded.apply },
      message: "Ship harness/2026-09-13-1529-bootstrap",
    }).then(
      () => "nothing was thrown",
      (error: unknown) => error,
    );

    expect(thrown).toBeNull();
    expect(recorded.joined()).not.toMatch(/git push/);
  });

  it("compares nothing when no ship pull request is open", async () => {
    const recorded = recorder({ branchAlive: false, openPullRequest: false });

    await call({ recorded, message: "Ship harness/2026-09-13-1529-bootstrap" });

    const log = recorded.joined();

    expect(log).not.toContain("git fetch origin bot/ship/");
    expect(log).not.toContain("FETCH_HEAD HEAD");
    expect(log).toMatch(/git push --force origin HEAD:refs\/heads\/bot\/ship\//);
    expect(log).toMatch(/gh pr create --base main --head bot\/ship\//);
  });

  it("labels the shipping pull request completed", async () => {
    const recorded = recorder({ branchAlive: false });

    await call({ recorded, message: "Ship harness/2026-09-13-1529-bootstrap", shipping: true });

    expect(recorded.joined()).toMatch(/--label harness --label completed/);
  });

  it("fails loudly and stops when the push is refused", async () => {
    const recorded = recorder();
    const refusing = (input: { command: string; args: string[] }): string => {
      if (input.args[0] === "push") {
        throw new Error("! [rejected] HEAD -> harness/2026-09-13-1529-bootstrap (fetch first)");
      }

      return recorded.run(input);
    };

    await expect(call({ recorded: { run: refusing, apply: recorded.apply } })).rejects.toThrow(
      /push to harness\/2026-09-13-1529-bootstrap was refused; another run moved it — the next run recomputes\n.*\[rejected\]/,
    );

    expect(recorded.joined()).not.toMatch(/--force/);
    expect(recorded.joined().match(/git push/g)?.length ?? 0).toBe(0);
  });
});
