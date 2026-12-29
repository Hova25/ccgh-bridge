---
title: Number a record taken over by another pull request
date: 2026-12-29
issue: null
pr: null
---

# Number a record taken over by another pull request

When a second pull request brought back the record of a fix, the record kept the number of the first one in `pr`,
though that one was closed and never merged. Worse, when the second branch was cut before the bridge's commit, the
record came without its issue: the bridge knew the issue existed, so it did not create it, and did not write its
number either. The pull request then had no `Closes` line, and merging it left the issue open.

The bridge wrote `pr` only where it was `null`, and looked for it by the name of the branch, which found the first
pull request again. Now, for a record that the pull request of a fix adds and the base branch does not have:

- `pr` takes the number of that pull request, whatever was there;
- `issue`, when it is empty, takes the number of the issue the bridge opened for the record, and the pull request
  receives its `Closes` line.

A record the base branch already has is left alone, and so is one a pull request only modifies.

**When two open pull requests carry the same record, `pr` is not written.** Each run would otherwise put its own
number back. The run says which ones they are. Closing one starts nothing on the other, so the workflow has to be
run again there, or a commit pushed.

**An issue is the bridge's own when both its author and its last line say so**: the account the bridge writes with,
and the `generated-from` mark that ends every body it writes. Its title counts for nothing, and neither does the mark
alone, since anyone can open an issue that carries it. When several issues qualify, or when only issues of somebody
else name the record, the bridge writes nothing in the record and says so. An action given the token of another
GitHub App than the one of Actions falls in that second case: nothing tells the bridge its own name there.

**The same proof is now asked before an issue is closed or opened again.** Since 1.8.1 the bridge closes the issue of
a fix whose pull request was given up, and it knew that issue by the mark alone: in the trial of this fix it closed
one that a person had written by hand. Such an issue is now left alone, and the run names it. It no longer turns the
nightly check red either, since anyone could then do so with a copied mark.

A fix that no issue names still gets a new one, as before. The records already merged with the wrong number are not
corrected.
