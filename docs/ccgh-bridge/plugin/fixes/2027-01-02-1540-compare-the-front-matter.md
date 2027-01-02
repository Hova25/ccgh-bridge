---
title: Compare the front matter
date: 2027-01-02
issue: null
pr: null
---

# Compare the front matter

Some fields of a document belong to a program: `issue`, `pr` and `github:` to the bridge, `status` and the names of a promotion to the
promotion script. A Claude hook refuses to write them by hand. It looked for their names in the text it was sent, without reading the file
or telling the front matter from the body, and was wrong both ways:

- **It refused what changes nothing.** A specification the scaffold had just created could not be written in full with the `status: draft`
  it already had, although `/ccgh:write-spec` asks for exactly that. An edit of a task whose example holds `state: "sent"` was refused too.
- **It let changes through.** Replacing the word `draft` with `ready` was accepted, and so were `"status": ready`, `github: { pr: 3 }` on one
  line, another number in place of an `issue`, and erasing one.

The hook now works out what the file will hold after the call, reads the front matter before and after with the reader ccgh uses
everywhere, and refuses only when a protected field changes value. How the field is spelled, and what the body says, no longer matter.

| What a write or an edit does | Answer |
| --- | --- |
| Keeps every protected field as it is, `status: ready` included | accepted |
| Changes one, or erases one that is filled | refused |
| Creates a specification as a `draft`, its other protected fields null or absent | accepted |
| Takes a specification from `ready` or `active` back to `draft` | refused |
| Gives a decision another status than `accepted` or `superseded` | refused, as before |

A null, an empty list and a missing key count as the same: nobody has written the field yet.

**What cannot be compared is refused**, with the reason: a file that cannot be read, a text to replace that is not in the file, or a front
matter that is not valid YAML, before or after. Claude therefore cannot repair with these tools a front matter that is already broken:
someone does, or the file is taken back from git. Only Markdown files are judged, since ccgh reads a front matter in no other.

The refusal of a changed field now gives both values, `Refusing to change status from draft to ready.`, where it said
`Refusing to write status: ready.`.

`/ccgh:open-iteration` and `/ccgh:write-spec` say the same as the hook: writing a value again is no change, and a promoted
specification keeps its status.

One existing test changed its meaning. It expected `draft` to be refused on any specification that exists. It now expects that only on one
that is `ready`, and `draft` over `draft` is accepted. The other tests of the rule expect what they expected; they now say what the file
holds. So does one of `hooks/judge.test.ts`, whose `issue: 3` moved into a front matter, where it is still refused.

CI was already a second barrier for the status: `ccgh validate` refuses a specification that is `ready` with no `validated_by`.

Tried through the real hook after a real scaffold, on 17 writes and edits: the former rule was wrong on 10, this one on none. The 244
documents of this repository can each be written again as they are. A call takes about as long as before.
