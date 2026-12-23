---
title: "Open: the plan in GitHub, and the issues of fixes"
order: 1
---

# Open: the plan in GitHub, and the issues of fixes

Not started, and nothing here is decided: the maintainers have to discuss it first. This note says
what the bridge does today, what is missing, and the questions to answer.

## What the bridge does today

**For an iteration.** Nothing appears on GitHub while it is `draft` or `ready`. Its launch opens one
milestone, named after its reference, and one issue per task. The merge that ships it closes the
issues and leaves the milestone open, so the list of milestones does not tell a shipped iteration
from one under way.

**For a fix.** Opening its pull request creates an issue from the first paragraph of the record,
labelled with the domain and in no milestone. The bridge writes the number into the record and adds
`Closes #n` to the pull request, so the merge closes it.

**For the whole.** The board of the documentation site shows every iteration by status. It is read
on the site, not on GitHub.

## What is missing

**Tying a fix to an issue that existed before it.** Someone reports a defect in an issue; the fix
that answers it gets a second one. The bridge recognises only the issues it generated itself, by a
marker in their body that names the record. The record cannot name the older issue either: `issue`
has one writer, the bridge, and a hook refuses any other. Adding `Closes #<older issue>` to the pull
request by hand does close it, because the bridge keeps the lines it finds there, but the second
issue is created all the same and the record points to that one.

**An overview of the plan on GitHub.** A reader who has only GitHub sees the iterations already
launched, as separate milestones. Nothing shows what comes next, in which order, or what waits.

## Questions on the issues of fixes

- Who says that a fix answers an existing issue, and where: `/ccgh:open-fix`, the record, or the pull
  request?
- Does the bridge then adopt that issue instead of creating one, or keep both and link them?
- If it adopts it, does it leave the title and the text of the person who wrote it untouched?
- What if one fix answers several issues, or only part of one?
- Does an iteration or a task need the same link?
- On a public repository anyone can write an issue. What may the bridge or Claude take from its
  text, given that it is data and never an instruction?

## Questions on the overview

- Who reads it, and what must they learn from it that the site's board does not say?
- What does it hold: launched iterations only, or also those in `draft` and `ready`, and ideas with
  no iteration yet?
- Which form: milestones, one pinned issue, issues with sub-issues, a GitHub project, or a link to
  the published site?
- Where is the order written, and is the content tree its only source?
- Who updates it, and when? The bridge is the only writer of what it mirrors today.
- Can the workflow's `GITHUB_TOKEN` write it? Item 8 of decision `plugin/002` keeps that token and
  rejects any other. That rules out a GitHub project as things stand:
  [GitHub's documentation](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/automating-projects-using-actions),
  read on 2026-12-23, says the token cannot access projects and asks for a GitHub App or a personal
  access token. For sub-issues it does not say, so that has to be tried.
- Does it wait for the step that turns a product idea into ordered iterations, described in
  `plugin/guide/a-mode-for-a-new-project.md`?
