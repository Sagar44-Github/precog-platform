# Backup and checkpoints for the console-best redesign

| Item | Value |
|---|---|
| Date | 2026-12-18 |
| Backup commit | `69556e41a7e7e7d1ff704e0bace2ee2ac6089e13` |
| Branch it was taken from | `MainBackup` (contains the viz, graph and detect merges that `main` does not have; the in-progress working-tree changes were committed first as "chore: snapshot in-progress …") |
| Backup branch | `backup/pre-console-best` (pushed to origin) |
| Backup tag | `backup-pre-console-best-2026-12-18` (pushed to origin) |
| Work branch | `console-best` |
| Baseline tests | pytest 769 passed / 1 failed / 1 skipped (202 s); web 257 passed (8 s) |

Never modify, rebase, delete or force-push the backup branch or tag.

## Restore

To put the working branch you are on back to the exact pre-redesign state:

```powershell
git switch main
git reset --hard 69556e41a7e7e7d1ff704e0bace2ee2ac6089e13
```

`main` itself is behind the backup commit (it lacks the viz/graph/detect merges), so the reset above moves `main`
forward to the backup. To restore `MainBackup` instead, use `git switch MainBackup` in the first line.

## Checkpoints

Each phase ends with a commit; if a phase regresses the suites and cannot be fixed, it is reverted with `git revert`.

| Phase | Commit | Tests after |
|---|---|---|
| 1 – audit and baseline | `10e9350` | unchanged from baseline (docs only) |
| 2 – labs, range engine, generator, results, contracts, defects | `3720612` | pytest 885 passed, 1 skipped (baseline: 1 failure, now fixed); web 260 passed |
| 3 – 3D engine (engine, world, logic, lab scene modules, scene tokens) | `8455ce1` | pytest 886 passed, 1 skipped; contracts 78 OK; web 280 passed |
| 4 – 3D console experience in the replay-console layout, labs, landing city, e2e | `3925607` | same suites as phase 3; range e2e 21/21 steps, 0 console/page/HTTP errors; landing audit 0 errors |
| 5 – verification, perf, picking and layout fixes, docs, rebuilt `web_dist` | the commit that adds this row (`git log --grep phase-5`) | pytest 886 passed, 1 skipped; contracts 78 OK; web 281 passed; range e2e 21/21 with video; landing audit 0 errors (details in `docs/console_audit.md` §8–11) |
