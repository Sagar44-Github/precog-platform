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
