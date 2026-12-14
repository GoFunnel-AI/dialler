---
name: babysit
description: Take one PR through AI code review until no valid finding is left - fix real findings, rebut wrong ones with checkable evidence, at most 2 rounds. Use after opening a PR, as part of ship-change.
---

# Babysit: the AI review loop

1. **Run a fresh reviewer on the exact change:** `/code-review low <PR number>` for class A and B, `/code-review medium <PR
   number>` for class C. Without a PR, give it your branch name. `/code-review` reviews the chat's own folder unless you give
   it a target.
   - If it comes back empty or reviews the wrong code, start a fresh reviewer agent on `git diff origin/main...HEAD` from
     your worktree instead.
2. **Each finding:**
   - **Real:** fix it in its own commit.
   - **Wrong:** reply on the PR with proof anyone can check (file:line, a test, a command and its output).
3. **Review again** on the new head. Stop when a round has no real finding.
4. **At most 2 rounds.** Still finding new problems after 2: cut the change back to its smallest version, or tell the
   owner what's left in one line and put it in your `NEXT.md` row. Never merge around it.
