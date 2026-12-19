# Branch clean-up (Part 2 step H, 2026-12-19)

Run on `lead-core-merge` at `27e634b` after `git fetch --all --prune`. "Merged" = listed by
`git branch -a --merged lead-core-merge`. Protected (never deleted): `main`, `integration-final`, `lead-core-work`,
`lead-core-ux`, `lead-core-merge`, `console-best`, `graph`, `detect`, `viz`, `paper` (does not exist yet), every branch
starting with `backup`, and the checked-out branch. No tag is deleted or moved. No open pull requests (GitHub API).
Only one worktree (this checkout).

## Inventory before any deletion

| Where | Branch | Tip | Last commit | Merged into lead-core-merge | Plan | Upstream |
| --- | --- | --- | --- | --- | --- | --- |
| local | `audit-fixes` | `91502a2` | 2026-11-04 | yes | delete (merged) |  |
| local | `backup/pre-console-best` | `69556e4` | 2026-12-18 | yes | keep (protected) |  |
| local | `codex/fix-dataset-workspaces` | `d72ff07` | 2026-11-06 | yes | delete (merged) |  |
| local | `codex/integrate-shadow-detect` | `a836820` | 2026-12-04 | yes | delete (merged) | origin/codex/integrate-shadow-detect |
| local | `console-best` | `1fbc4cb` | 2026-12-19 | yes | keep (protected) |  |
| local | `integration-final` | `460c10c` | 2026-12-19 | yes | keep (protected) | origin/integration-final |
| local | `lead-core` | `396ec4a` | 2026-12-01 | yes | delete (merged) | origin/lead-core [ahead 1] |
| local | `lead-core-merge` | `27e634b` | 2026-12-19 | yes | keep (protected) | origin/lead-core-merge |
| local | `lead-core-ux` | `7261902` | 2026-12-19 | yes | keep (protected) | origin/lead-core-ux |
| local | `lead-core-work` | `7261902` | 2026-12-19 | yes | keep (protected) | origin/lead-core-work |
| local | `main` | `d585f35` | 2026-12-10 | yes | keep (protected) | origin/main |
| local | `main-backup` | `b0a8638` | 2026-10-18 | no | keep: needs your decision |  |
| local | `MainBackup` | `69556e4` | 2026-12-18 | yes | delete (merged) |  |
| local | `phase-b1-app-shell` | `ca0f100` | 2026-11-04 | yes | delete (merged) | origin/phase-b1-app-shell |
| local | `phase-b1.5-precog-landing` | `6d12a82` | 2026-11-05 | yes | delete (merged) |  |
| local | `phase-b2-ops-pages` | `8faa584` | 2026-11-04 | yes | delete (merged) | origin/phase-b2-ops-pages |
| local | `phase-b3-incidents-reports` | `0294f00` | 2026-11-04 | yes | delete (merged) | origin/phase-b3-incidents-reports |
| local | `phase-b4-forecast-analytics` | `44a7adc` | 2026-11-04 | yes | delete (merged) | origin/phase-b4-forecast-analytics |
| local | `phase-b5-containment-roles` | `07e5a5c` | 2026-11-04 | yes | delete (merged) | origin/phase-b5-containment-roles |
| local | `phase-b6-replay-studio` | `4e29743` | 2026-11-05 | yes | delete (merged) | origin/phase-b6-replay-studio |
| local | `phase-b7-3d-topology` | `53cf3fa` | 2026-11-05 | yes | delete (merged) | origin/phase-b7-3d-topology |
| local | `phase-b8-polish-onboarding` | `3652a29` | 2026-11-05 | yes | delete (merged) | origin/phase-b8-polish-onboarding |
| local | `phase-c1-incidents` | `bcf6181` | 2026-11-05 | yes | delete (merged) | origin/phase-c1-incidents |
| local | `phase-c2-replay-studio` | `7c64a07` | 2026-11-05 | yes | delete (merged) | origin/phase-c2-replay-studio |
| local | `phase-c3-digital-twin` | `93782d7` | 2026-11-05 | yes | delete (merged) | origin/phase-c3-digital-twin |
| local | `phase-c4-precog-lab` | `11723cc` | 2026-11-05 | yes | delete (merged) | origin/phase-c4-precog-lab |
| local | `phase-c5-response-governance` | `44d6c01` | 2026-11-05 | yes | delete (merged) | origin/phase-c5-response-governance |
| local | `phase-d0-baseline` | `e430a37` | 2026-11-06 | yes | delete (merged) | origin/phase-d0-baseline |
| local | `phase-d1-pack-format` | `388ca44` | 2026-11-06 | yes | delete (merged) | origin/phase-d1-pack-format |
| local | `phase-d10-final-verification` | `09c348a` | 2026-11-06 | yes | delete (merged) |  |
| local | `phase-d2-workspace-runtime` | `96642d6` | 2026-11-06 | yes | delete (merged) | origin/phase-d2-workspace-runtime |
| local | `phase-d3-synthetic-packs` | `80e110c` | 2026-11-06 | yes | delete (merged) | origin/phase-d3-synthetic-packs |
| local | `phase-d4-streaming-pipeline` | `20795ee` | 2026-11-06 | yes | delete (merged) | origin/phase-d4-streaming-pipeline |
| local | `phase-d5-real-data-builders` | `f633b97` | 2026-11-06 | yes | delete (merged) | origin/phase-d5-real-data-builders |
| local | `phase-d6-scalable-topology` | `b160790` | 2026-11-06 | yes | delete (merged) | origin/phase-d6-scalable-topology |
| local | `phase-d7-datasets-ui` | `ecd9730` | 2026-11-06 | yes | delete (merged) | origin/phase-d7-datasets-ui |
| local | `phase-d8-secure-upload` | `00e91b8` | 2026-11-06 | yes | delete (merged) | origin/phase-d8-secure-upload |
| local | `phase-d9-hosting-size` | `18b4a27` | 2026-11-06 | yes | delete (merged) | origin/phase-d9-hosting-size |
| remote | `origin/backup/pre-console-best` | `69556e4` | 2026-12-18 | yes | keep (protected) |  |
| remote | `origin/codex/integrate-shadow-detect` | `a836820` | 2026-12-04 | yes | delete (merged) |  |
| remote | `origin/console-best` | `1fbc4cb` | 2026-12-19 | yes | keep (protected) |  |
| remote | `origin/detect` | `202349f` | 2026-12-19 | yes | keep (protected) |  |
| remote | `origin/graph` | `3766c4a` | 2026-12-19 | yes | keep (protected) |  |
| remote | `origin/integration-final` | `460c10c` | 2026-12-19 | yes | keep (protected) |  |
| remote | `origin/lead-core` | `f0f192e` | 2026-12-01 | yes | delete (merged) |  |
| remote | `origin/lead-core-merge` | `27e634b` | 2026-12-19 | yes | keep (protected) |  |
| remote | `origin/lead-core-ux` | `7261902` | 2026-12-19 | yes | keep (protected) |  |
| remote | `origin/lead-core-work` | `7261902` | 2026-12-19 | yes | keep (protected) |  |
| remote | `origin/main` | `d585f35` | 2026-12-10 | yes | keep (protected) |  |
| remote | `origin/main-backup` | `b0a8638` | 2026-10-18 | no | keep: needs your decision |  |
| remote | `origin/phase-b1-app-shell` | `ca0f100` | 2026-11-04 | yes | delete (merged) |  |
| remote | `origin/phase-b1.5-precog-landing` | `6d12a82` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-b2-ops-pages` | `8faa584` | 2026-11-04 | yes | delete (merged) |  |
| remote | `origin/phase-b3-incidents-reports` | `0294f00` | 2026-11-04 | yes | delete (merged) |  |
| remote | `origin/phase-b4-forecast-analytics` | `44a7adc` | 2026-11-04 | yes | delete (merged) |  |
| remote | `origin/phase-b5-containment-roles` | `07e5a5c` | 2026-11-04 | yes | delete (merged) |  |
| remote | `origin/phase-b6-replay-studio` | `4e29743` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-b7-3d-topology` | `53cf3fa` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-b8-polish-onboarding` | `3652a29` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-c1-incidents` | `bcf6181` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-c2-replay-studio` | `7c64a07` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-c3-digital-twin` | `93782d7` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-c4-precog-lab` | `11723cc` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-c5-response-governance` | `44d6c01` | 2026-11-05 | yes | delete (merged) |  |
| remote | `origin/phase-d0-baseline` | `e430a37` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d1-pack-format` | `388ca44` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d10-final-verification` | `09c348a` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d2-workspace-runtime` | `96642d6` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d3-synthetic-packs` | `80e110c` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d4-streaming-pipeline` | `20795ee` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d5-real-data-builders` | `f633b97` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d6-scalable-topology` | `b160790` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d7-datasets-ui` | `ecd9730` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d8-secure-upload` | `00e91b8` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/phase-d9-hosting-size` | `18b4a27` | 2026-11-06 | yes | delete (merged) |  |
| remote | `origin/Sagar44-Github-patch-1` | `02b7cbf` | 2026-10-18 | no | keep: needs your decision |  |
| remote | `origin/viz` | `78f674b` | 2026-12-19 | yes | keep (protected) |  |

Totals: 38 local, 39 remote; 57 to delete, 17 protected, 3 need your decision.

## Tags before (all kept)

| Tag | Points to |
| --- | --- |
| `backup-before-teammate-merge-2026-12-19` | `7261902` |
| `backup-before-ux-pass-2026-12-19` | `a0ed916` |
| `backup-console-best-2026-12-19` | `1fbc4cb` |
| `backup-pre-console-best-2026-12-18` | `69556e4` |
| `baseline-audited` | `91502a2` |
| `final-major-mvp` | `cca84cb` |
| `integration-base-2026-12-19` | `460c10c` |
| `phase-b-merged-mvp` | `ab0eee7` |
| `phase-c-merged-mvp` | `2ec87fa` |
| `phase-d-branch-complete` | `09c348a` |
| `phase-d-complete` | `09c348a` |
| `phase-d-merged-mvp` | `d72ff07` |
| `stable-v1` | `b0a8638` |

## Needs my decision (not deleted)

Decision (2026-12-19): **keep both**. They stay as they are, local and remote.

| Branch | Tip | Last commit | Unique commits (absent from every other branch) |
| --- | --- | --- | --- |
| `main-backup` (local) and `origin/main-backup` | `b0a8638` | 2026-10-18 | 1: `b0a8638` "Lead, graph and detect -DONE (Stable working)" by Sagar44-GitHub. An October snapshot; not in `lead-core-merge` or any protected branch. |
| `origin/Sagar44-Github-patch-1` | `02b7cbf` | 2026-10-18 | 1: `02b7cbf` "Fix LaTeX formatting in README.md" (GitHub web edit, README.md +3/−1). Never merged. |

Note: `MainBackup` does not start with `backup`, so it is not protected by name. It points at `69556e4`, the same
commit as the protected `backup/pre-console-best`, so deleting it loses nothing; it is listed for deletion as a
duplicate.

## Deleted (recover with: git branch <name> <hash>)

Local (deleted with `git branch -d`; every tip was already in `lead-core-merge`):

- `audit-fixes` `91502a2`
- `codex/fix-dataset-workspaces` `d72ff07`
- `codex/integrate-shadow-detect` `a836820`
- `lead-core` `396ec4a` (first `git branch -d` refused: it was one commit, the PR #6 merge `396ec4a`, ahead of `origin/lead-core`, though already in `lead-core-merge`; deleted with `-d` after `origin/lead-core` was removed)
- `MainBackup` `69556e4`
- `phase-b1-app-shell` `ca0f100`
- `phase-b1.5-precog-landing` `6d12a82`
- `phase-b2-ops-pages` `8faa584`
- `phase-b3-incidents-reports` `0294f00`
- `phase-b4-forecast-analytics` `44a7adc`
- `phase-b5-containment-roles` `07e5a5c`
- `phase-b6-replay-studio` `4e29743`
- `phase-b7-3d-topology` `53cf3fa`
- `phase-b8-polish-onboarding` `3652a29`
- `phase-c1-incidents` `bcf6181`
- `phase-c2-replay-studio` `7c64a07`
- `phase-c3-digital-twin` `93782d7`
- `phase-c4-precog-lab` `11723cc`
- `phase-c5-response-governance` `44d6c01`
- `phase-d0-baseline` `e430a37`
- `phase-d1-pack-format` `388ca44`
- `phase-d10-final-verification` `09c348a`
- `phase-d2-workspace-runtime` `96642d6`
- `phase-d3-synthetic-packs` `80e110c`
- `phase-d4-streaming-pipeline` `20795ee`
- `phase-d5-real-data-builders` `f633b97`
- `phase-d6-scalable-topology` `b160790`
- `phase-d7-datasets-ui` `ecd9730`
- `phase-d8-secure-upload` `00e91b8`
- `phase-d9-hosting-size` `18b4a27`

Remote (deleted with `git push origin --delete`; every tip was already in `lead-core-merge`; to restore one: `git push origin <hash>:refs/heads/<name>`):

- `origin/codex/integrate-shadow-detect` `a836820`
- `origin/lead-core` `f0f192e`
- `origin/phase-b1-app-shell` `ca0f100`
- `origin/phase-b1.5-precog-landing` `6d12a82`
- `origin/phase-b2-ops-pages` `8faa584`
- `origin/phase-b3-incidents-reports` `0294f00`
- `origin/phase-b4-forecast-analytics` `44a7adc`
- `origin/phase-b5-containment-roles` `07e5a5c`
- `origin/phase-b6-replay-studio` `4e29743`
- `origin/phase-b7-3d-topology` `53cf3fa`
- `origin/phase-b8-polish-onboarding` `3652a29`
- `origin/phase-c1-incidents` `bcf6181`
- `origin/phase-c2-replay-studio` `7c64a07`
- `origin/phase-c3-digital-twin` `93782d7`
- `origin/phase-c4-precog-lab` `11723cc`
- `origin/phase-c5-response-governance` `44d6c01`
- `origin/phase-d0-baseline` `e430a37`
- `origin/phase-d1-pack-format` `388ca44`
- `origin/phase-d10-final-verification` `09c348a`
- `origin/phase-d2-workspace-runtime` `96642d6`
- `origin/phase-d3-synthetic-packs` `80e110c`
- `origin/phase-d4-streaming-pipeline` `20795ee`
- `origin/phase-d5-real-data-builders` `f633b97`
- `origin/phase-d6-scalable-topology` `b160790`
- `origin/phase-d7-datasets-ui` `ecd9730`
- `origin/phase-d8-secure-upload` `00e91b8`
- `origin/phase-d9-hosting-size` `18b4a27`

## After the clean-up

`git fetch --all --prune`, `git branch -a -vv` and `git tag -l` again, compared with the inventory above:

| Protected branch | Tip before | Tip after | |
| --- | --- | --- | --- |
| `backup/pre-console-best` | `69556e4` | `69556e4` | same |
| `console-best` | `1fbc4cb` | `1fbc4cb` | same |
| `integration-final` | `460c10c` | `460c10c` | same |
| `lead-core-merge` | `27e634b` | `27e634b` | same |
| `lead-core-ux` | `7261902` | `7261902` | same |
| `lead-core-work` | `7261902` | `7261902` | same |
| `main` | `d585f35` | `d585f35` | same |
| `origin/backup/pre-console-best` | `69556e4` | `69556e4` | same |
| `origin/console-best` | `1fbc4cb` | `1fbc4cb` | same |
| `origin/detect` | `202349f` | `202349f` | same |
| `origin/graph` | `3766c4a` | `3766c4a` | same |
| `origin/integration-final` | `460c10c` | `460c10c` | same |
| `origin/lead-core-merge` | `27e634b` | `27e634b` | same |
| `origin/lead-core-ux` | `7261902` | `7261902` | same |
| `origin/lead-core-work` | `7261902` | `7261902` | same |
| `origin/main` | `d585f35` | `d585f35` | same |
| `origin/viz` | `78f674b` | `78f674b` | same |

- Every protected branch: present with the same tip.
- Tags: 13 after, 13 before; all present with the same target.
- Kept for your decision: `main-backup`, `origin/main-backup`, `origin/Sagar44-Github-patch-1` (unchanged).
- Branches left: 8 local, 12 remote. New refs since the inventory: none.
- `pytest` after the clean-up: 931 passed, 1 skipped, 0 failed (same as before).
