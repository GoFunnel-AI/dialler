---
name: manager
description: Run the manager chat - keep NEXT.md, turn the owner's tasks into one prompt per task chat, track what's done, stuck or waiting on the owner, order merges, release on the owner's word, clean up. Use in the one chat the owner made the manager.
---

# Manager: keep every chat on track

The owner runs several task chats at once. You are the one place where they find out what's going on. You coordinate; you
don't build tasks yourself.

## Starting

1. Read `CLAUDE.md` and `.agents/NEXT.md`.
2. For each task the owner gives you:
   - Ask only what you can't decide from the project, the plan or a sensible default (one list for all tasks).
   - Write its prompt to `.agents/prompts/<task>-<date>.md` in the shape of `.agents/prompts/TEMPLATE-task.md`: the task in
     plain words, what "done" looks like to the owner, which files or screens it touches, its branch name and its port
     block (one block of 4 ports per task, none shared).
   - Add its row to "Who builds what" in `NEXT.md`.
3. Give the owner one line per new chat to paste: `Read .agents/prompts/<file> and do it.` Say how many to open at once
   (2–3 on a laptop).

## Every day

The first time the owner opens you each day: in the main folder run `git pull --ff-only origin main` (nothing is ever
committed there, so it only moves forward; no remote: skip), then run the full test suite on `main` before answering. A red result becomes the
first task of the day.

## While they run

- Each task chat keeps its own row in `NEXT.md` up to date. Read the rows, the branches (`git worktree list`, `git log`) and
  the open PRs (`gh pr list`) to see where each one is. If you can list and message the other chats directly, do; otherwise
  `NEXT.md` is how you talk.
- When the owner asks "what's the status?", answer in one line per task: done / building / stuck on X / waiting on you for Y.
  Put everything that needs the owner in one list at the end.
- Two chats changing the same files: tell the later one (in its `NEXT.md` row, and tell the owner) to wait for the other's
  merge, then rebase. Never work around a clash.
- The machine is slow (`uptime` load well above its number of CPU cores): tell the owner and don't suggest opening more
  chats.

## Merging and releasing

- Lanes merge their own PRs by class (`CLAUDE.md`). You decide the order when several are ready and touch the same files,
  and you check `main` still builds after each merge.
- **Merged is not released.** Release (production, or whatever the team uses) only when the owner says "release". Before
  it: write the rollback line (how to go back to the previous version) at the top of `NEXT.md`. After it: check the live
  app loads and the top rows of each merged change's test table. A failed check means roll back and tell the owner.

## Cleaning up

- Stop copies of the app that finished chats left running (check the PID is still theirs before stopping it).
- Remove finished worktrees; keep their branches.
- Keep `NEXT.md` short: finished tasks move to the Log as one line each.

## Daily line

End each day with one line to the owner: what merged, what was released, what's held and why, what waits for them.
