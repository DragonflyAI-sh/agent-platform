# Follow-up policies (admin automation)

Two named, narrowly scoped automation policies that act on **structured internal events and GitHub evidence**, never on notifications, Discord text, GitHub comment text or model output. Both are **off by default**, run only on the admin install (ORBIT), and once the admin switches one on, it does not ask for a confirmation per event. Code: `src/follow-ups.ts`; tests: `test/follow-ups.test.ts` (mocked GitHub, no real repository or deployment).

| Policy | Trigger | What it does |
| --- | --- | --- |
| `review-merge-prep` | the review-completed event of an ORBIT review (`src/review.ts`) | verifies the persisted non-blocking verdict for the exact PR head, launches one merge-prep job, then ORBIT's executor re-checks and merges, verifies the merge on GitHub and sends one result notification |
| `platform-sync` | a verified merge of an eligible agent-platform job PR into the configured branch | one follow-up per instance repo (orbit, nova), each pinned to the same upstream merge commit, through the existing Platform sync workflow; one version notification with each instance's verified outcome |

Nothing else changes. The existing PR review Actions follow-up (one review per ORBIT-opened PR, its comment and notification) works as before and is reused: policy 1 reads the review's persisted record and never launches a duplicate review of the same head. Auto-fix proposals (`docs/auto-fix.md`) and every chat launch and steer confirmation are unchanged: these policies never create, confirm or skip a proposal card, and there is no generic bypass. Nova (a standard install) never runs either policy, and no Nova user can reach it.

## Scope

- **Repos** (`ORBIT_POLICY_REPOS`): the project repos whose ORBIT-opened job PRs `review-merge-prep` may act on. Empty means off.
- **Base branches** (`ORBIT_POLICY_BASES`, default `main`): a PR aimed at another base is left alone.
- **Job kinds** (`ORBIT_POLICY_JOB_KINDS`, default `work`): `work` and/or `fix` (a job launched from an auto-fix proposal). Review, research and merge-prep jobs never qualify.
- **Sync source** (`ORBIT_POLICY_SYNC_SOURCE`, default `DragonflyAI-sh/agent-platform`) and **branch** (`ORBIT_POLICY_SYNC_BRANCH`, default `main`); **targets** (`ORBIT_POLICY_SYNC_TARGETS`, for example `DragonflyAI-sh/orbit,DragonflyAI-sh/nova`). Empty targets mean off; a target equal to the source is refused (it would loop).

The PR must be the job's own: the job's routine maps to the repo (`ORBIT_ROUTINE_REPOS`), the job's recorded PR is the reviewed PR, its head is `orbit/<job>` in that repo, and the review is the job's canonical review.

## Opt-in

In `orbit.env` on the admin host (both are off when unset; any value other than on/off keeps the policy off and the startup log says why):

| Setting | Default | Meaning |
| --- | --- | --- |
| `ORBIT_POLICY_MERGE_PREP` | off | `on` enables `review-merge-prep` |
| `ORBIT_POLICY_PLATFORM_SYNC` | off | `on` enables `platform-sync` |
| `ORBIT_POLICY_REPOS` | (empty) | comma-separated `owner/name` allowlist for policy 1 |
| `ORBIT_POLICY_BASES` | `main` | allowed base branches |
| `ORBIT_POLICY_JOB_KINDS` | `work` | `work`, `fix` |
| `ORBIT_POLICY_MERGE_METHOD` | `merge` | `merge`, `squash` or `rebase` (the method GitHub uses; ORBIT never rewrites a branch) |
| `ORBIT_POLICY_CHECK_WAIT_MINUTES` | `60` | how long pending checks (and an uncomputed mergeability) are waited for, 5..360 |
| `ORBIT_POLICY_MAX_PREP_ROUNDS` | `2` | merge-prep jobs per PR, 1..3 |
| `ORBIT_POLICY_SYNC_SOURCE` / `_BRANCH` / `_TARGETS` | see above | policy 2 scope |

A policy only acts on events after it was switched on (its activation time is stored): turning it on never sweeps up older reviews or merges. The startup line `follow-up policies: ...` says what is on, the scope, and which credential is missing.

## Credentials

Each is a systemd credential, read per use, never logged, never given to a runner. Use fine-grained tokens limited to the listed repos.

| Credential | Used for | Permissions |
| --- | --- | --- |
| `orbit.github-orbit-prs` (existing) | reading the PR, checks, statuses, reviews, branch protection summary and rules, compares | as today (Pull requests read/write, Contents read) |
| `orbit.github-merge` (new) | the merge (`PUT /pulls/<n>/merge` with the head SHA) and the fast-forward of `orbit/<job>` to a verified merge-prep commit | Contents read/write and Pull requests read/write on the `ORBIT_POLICY_REPOS` repos only. **Not an admin** and not on a bypass list: GitHub must enforce branch protection against it. |
| `orbit.github-platform-sync` (new) | dispatching the instance's Platform sync workflow and reading its run, the `platform-sync` branch, the sync PR and its checks | Actions read/write, Contents read, Pull requests read, Checks/Commit statuses read on the instance repos only |

Missing credential: `review-merge-prep` stops blocked and says which one (nothing is merged without `orbit.github-merge`); `platform-sync` fails closed per instance and nothing is dispatched.

## Policy 1: review completion → merge-prep → verified result

1. **Event.** When a review job's verdict is stored, the reviewer emits `ReviewCompleted` (`src/review.ts`) in the same synchronous step. The follow-up records it (event id deduplicated) and re-reads the **persisted** review record: the review job is `done`, its recorded verdict is `no blocking issues`, it recorded the reviewed commit (`reviewedSha`), and it is the job's canonical review. The event's own verdict is never trusted; a mismatch is logged and the record wins. Unknown, blocking, ambiguous, `no verdict`, failed, unverified (no reviewed commit) and non-allowlisted reviews are recorded as `ineligible` and launch nothing (the review's own notification already reported them).
2. **Eligibility on GitHub.** On the next tick ORBIT reads the PR: open, not a draft, an allowed base, head `orbit/<job>` in the repo, and the head is **exactly** the reviewed commit. A moved head means the verdict is stale: the follow-up stops blocked, nothing is launched.
3. **Merge-prep job.** ORBIT launches one job of kind `merge-prep` on the job's routine, without a confirmation card (dispatch origin `orbit-follow-up`). Its brief: test-merge the base; with no conflict, push nothing; otherwise merge the base into its own `orbit/<merge-prep job>` branch, resolve only mechanical conflicts, run typecheck and tests, push only that branch; stop blocked on anything ambiguous or unsafe (judgement-call conflicts, lockfiles, migrations, workflow files, credentials or security code, failing tests). The runner never pushes to the PR branch or the base, never force-pushes or rebases, and has no PR or merge authority. A merge-prep job never opens a PR, never starts a review, and is never watched by auto-fix.
4. **Applying a resolution.** What the runner pushed is read from GitHub, not its summary. A new commit is applied only if it **descends from the reviewed head** (compare: ahead, behind 0), and only as a **fast-forward** of `orbit/<job>` (`force: false`; GitHub refuses anything else). The old head's review and checks are then invalidated, and a **fresh review pinned to the new commit** is launched (it posts its findings like any review, but never replaces the job's canonical review outcome). Only a non-blocking verdict for the new head lets it continue; anything else stops blocked. The new head never gets another merge-prep job just because it is new, and merge-prep rounds are capped (`ORBIT_POLICY_MAX_PREP_ROUNDS`), so review/conflict loops end.
5. **Executor.** Before merging, ORBIT (not the runner) re-reads: the PR (open, non-draft, allowed base, head equal to the verified head; a head moved outside ORBIT stops it), the persisted non-blocking review **of that head**, branch protection (the base must be protected with at least one required check, else blocked), every check and status on the head (any failure blocks; pending or missing required checks wait up to `ORBIT_POLICY_CHECK_WAIT_MINUTES`, then block), approvals on the head against the readable requirement (ORBIT never approves), and GitHub's `mergeable_state` (`clean` or `has_hooks` only; `dirty`/`behind` start a bounded merge-prep round; `blocked` and the rest stop). It then merges with GitHub's head-SHA guard (`sha` = the verified head), so GitHub refuses if anything moved. Protection is never bypassed: the merge credential is not an admin.
6. **Verification and result.** A merge counts only when GitHub shows the PR merged and its merge commit on the base (compare). One result notification per PR: `merged` (job, PR, final commit), `blocked` or `failed` (job, PR, a clear reason, "Nothing was merged by ORBIT"). A merge request whose outcome is unknown (a transport error) is verified, never repeated; if it cannot be verified, the result is `failed`, not `merged`. A PR someone else merged meanwhile is verified and reported as merged outside ORBIT.

## Policy 2: verified upstream merge → ORBIT and Nova sync → version notification

1. **Trusted merge evidence.** Either policy 1's verified merge, or ORBIT's own read of an eligible upstream job PR (opened by ORBIT after the policy was switched on, within 14 days, polled every 10 minutes) that GitHub shows merged with its merge commit on the sync branch. Merges into instance repos (including their `Sync platform` PRs) and other repos never fan out.
2. **Fan-out.** One follow-up per target, keyed `sync:<upstream merge sha>:<instance>`, all pinned to the same upstream merge commit. A repeated event or poll finds the key and does nothing.
3. **Per instance**: if the instance's `main` already carries that commit (or a newer one that contains it), nothing is dispatched and that is the outcome. Otherwise ORBIT dispatches the **existing** Platform sync workflow (`.github/workflows/platform-sync.yml`, `workflow_dispatch`) with inputs `ref=<upstream sha>` and `request=<id>`; the run name carries the request id, so ORBIT finds its run. It waits for the run (10 minutes to appear, 90 to finish), then verifies on GitHub that the `platform-sync` branch's `PLATFORM_COMMIT` is exactly the pinned commit and that the open sync PR exists, and reads that PR's checks (bounded wait).
4. **Outcomes** (each verified): `sync-pr-ready` (sync PR open, carries the commit, checks passed: **not merged, not deployed**), `sync-pr-checks-failed`, `sync-pr-checks-pending`, `sync-pr-no-checks` (likely opened with the built-in token; `docs/platform-sync.md`), `already-on-main`, `already-newer`, `failed` (with the reason: dispatch refused, run failed or missing, a later sync replaced the pinned commit, no sync PR, credential missing).
5. **Version notification.** Once every instance has an outcome, one notification names the upstream repo, merge commit, PR and job, and each instance's outcome, run link and sync PR; it is urgent if any instance failed. It always says that a sync PR or a successful dispatch is not a deployment: merging the sync PR stays a person's decision, and deployment is not verified by this follow-up.

**Workflow contract.** The pinned dispatch needs the `ref` and `request` inputs this change adds to `.github/workflows/platform-sync.yml`. That file is a platform file, so it reaches orbit and nova through their normal Platform sync. Until an instance carries it, GitHub refuses the dispatch (HTTP 422, unexpected inputs) and that instance's follow-up **fails closed** with this requirement in its reason; nothing falls back to an unpinned sync. The workflow validates `ref` (40 lowercase hex) and `request` itself. Scheduled runs are unchanged (no inputs: `main`). The hourly run can replace the `platform-sync` branch with a newer `main`; ORBIT then reports the pinned version as replaced rather than claiming it.

## Idempotency, restarts, loops, audit

- Records live in `<state>/follow-ups.json` (written atomically like every store), keyed per work job PR (`merge-prep:<job>`) and per upstream merge and instance (`sync:<sha>:<instance>`), plus `version:<sha>`. Event ids are remembered (last 2,000), so a replayed or duplicate event does nothing. Each tick advances each record by one step; a restart resumes from the stored state and never relaunches a job it already launched (a fresh review that finished while ORBIT was down is read from its record).
- Out-of-order events: a follow-up review event that is not the one a record waits for, or a review of a head that is no longer current, is ignored and logged.
- Bounded: 5 consecutive GitHub read failures fail a record; pending checks wait at most the configured window; a merge-prep job is waited for 6 hours, a fresh review 4 hours; merge-prep rounds are capped; a merge is attempted once per head.
- Audit trail: every step is an entry (`at`, `key`, `what`, `detail`, and `refs`: source event, job, PR, commit, run, notification id) in the same file, so each outcome links its source event, jobs, GitHub evidence and notification.
- Nothing starts from a notification: notifications are outputs only, and their delivery (web or Discord) does not matter to the policies.

## Safe rollout

1. Deploy this change with both policies off (the default). Confirm the startup line says `follow-up policies: review-merge-prep off; platform-sync off`.
2. Let the normal Platform sync bring this `platform-sync.yml` into orbit and nova, and merge those sync PRs as usual.
3. Install `orbit.github-merge` and `orbit.github-platform-sync` with the permissions above; check the merge token's account is not an admin or bypass actor on the allowlisted repos.
4. Enable `review-merge-prep` with one repo in `ORBIT_POLICY_REPOS`. Watch the first result notifications and `<state>/follow-ups.json`.
5. Enable `platform-sync` with both targets after that. The first version notification should show the pinned commit and each instance's sync PR.

## Disable and rollback

- Set `ORBIT_POLICY_MERGE_PREP=off` and/or `ORBIT_POLICY_PLATFORM_SYNC=off` and restart ORBIT. Records in flight stop advancing (nothing more is launched, merged or dispatched); jobs already running finish on their own and are not acted on. Removing a credential stops only what it allows: the records that need it end blocked or failed, with the credential named.
- A merge made by the policy is an ordinary merge commit: revert it with a normal revert PR. A sync PR is never merged by ORBIT; close it to drop it.
- Rolling back this code leaves `<state>/follow-ups.json` unused; job records keep the `followUp` / `kind: merge-prep` fields, which older code ignores.

## What is and is not verified

Verified on GitHub by ORBIT: the PR's state, draft flag, base, head ref and exact head commit; check runs and statuses on that commit; the branch protection summary and branch rules readable without admin rights; approvals on that commit; mergeability; the merge (PR merged, merge commit on the base); that a merge-prep commit descends from the reviewed head; the dispatched run and its conclusion; `PLATFORM_COMMIT` on the instance's `platform-sync` branch and `main`; the sync PR and its checks.

Verified from ORBIT's own records: the review verdict and the commit the review started at (`reviewedSha`; the brief of a fresh review pins that commit, and the executor requires the PR head to still equal it).

Not verified: that the reviewer read exactly that commit (runner-reported; see `docs/pr-inspection.md`); classic-protection review requirements when not readable without admin rights (GitHub enforces them at merge and in `mergeable_state`, and ORBIT stops on anything but `clean`); that an instance deployed anything (merging the sync PR, the Delivery checks and the host's deploy timer are outside this follow-up); runner prose of any kind.
