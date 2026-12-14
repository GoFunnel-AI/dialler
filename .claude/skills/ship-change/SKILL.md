---
name: ship-change
description: Take one small change (one concern) to main through the gates in order - checks, browser test, PR, AI review, merge by risk class. Use when a change is built and ready to go in.
---

# Ship a change: one change to main, through every gate

Never skip a gate to go faster.

1. **Start right.** `git status`. Work on your own branch in your own worktree, never on `main`. `git fetch origin`, then
   rebase on `origin/main` (no remote: on `main`).
2. **Class.** Compare `.claude/risk-classes.txt` with every file you changed (`git diff --name-only origin/main...HEAD`, or
   `main...HEAD` without a remote): its path and its lines. The highest class wins. A file nothing matches is C. A change
   that does a C thing (reaches a person, money, sign-in, keys, deletes saved data) is C even if nothing matched.
3. **Checks this change touches:**
   - the type check / build;
   - the test files for the code you changed;
   - for class C only: one saved test that fails before your change and passes after it.
4. **Browser test** (skill `smoke`): every row passed, or "nothing visible".
5. **PR** to `main`. First push `git push -u origin HEAD`, then `gh pr create` (without GitHub: skip to step 6 with your
   branch). The PR says:
   - what and why, in plain English;
   - the class;
   - the decisions you made and why;
   - the test table with results and screenshot paths;
   - anything that has to happen at release (a new key, a database change).
6. **AI review** (skill `babysit`) until clean.
7. **Merge by class:**
   - **A:** merge it (`gh pr merge <n> --squash`; without GitHub: rebase your branch on `main`, then
     `git -C <main folder> merge --ff-only <branch>`; the main folder's `git status` must be clean, and this is the only
     command you run there).
   - **B:** one more fresh reviewer agent on the exact diff. Clean: merge the same way. A real finding: treat the PR as C.
   - **C:** don't merge yet. Put "waiting on the owner: <one line>" in your `NEXT.md` row and give the owner the link to your
     running copy. When the owner says "merge" for this PR in this chat, merge it the same way.
   - If `CLAUDE.md` says nothing merges without the owner's word, treat every class like C.
   - The manager may ask you to wait for another lane's PR first (same files). Then wait, rebase, re-run step 3, merge.
8. **After a merge:**
   - Update your `NEXT.md` row: PR, what changed, its class, anything needed at release.
   - `git -C <main folder> pull --ff-only origin main` (no remote: skip), so new chats load the newest `CLAUDE.md`, skills
     and risk classes.
   - Keep the branch.
   - Start the next piece from the new `main`.

**Never:** force-push `main`, push to `main` directly, merge past a red check, merge another chat's PR, or edit another
chat's files.
