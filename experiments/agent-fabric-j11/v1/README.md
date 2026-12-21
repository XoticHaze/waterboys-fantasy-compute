# J11 durable assignments — current operator entry point

## What works now

- The [reviewed Worker release](https://github.com/XoticHaze/waterboys-fantasy-compute/actions/runs/50786819521/job/156726862515) deployed on the existing private Service Binding. The original binding was preserved, and temporary diagnostics and ingress protections were restored.
- The [monitored release-evidence assignment](https://github.com/XoticHaze/waterboys-fantasy-compute/actions/runs/50789024280/job/156734267216) executed one real NVIDIA turn, saved its reply, forcibly stopped the runner, then accepted the same assignment from a fresh process without a provider credential. Its [immutable revision-6 checkpoint](https://github.com/XoticHaze/waterboys-fantasy-compute/blob/0e3899b7ca09dfd8499042cdc13afe5d1a3f5c88/experiments/agent-fabric-j11/v1/checkpoints/cc-release-evidence-20261221-r3.json) records `ACCEPTED`; the answer was `unknown` because the available historical receipts did not prove independent scheduling.
- **Next:** submit a distinct, admitted two-turn read-only assignment through the existing authenticated host and private binding, retain the first reply, then continue from the same saved ID. Do not replay the release, the closed assignment, or a consumed intent. The existing release-evidence workflow is pinned to one closed assignment; it is not a general task API. Independent pickup and the protected Agent Fabric serving step are separate and not proven by this job.

Use the existing binding and exact scoped route/turn reservation. No replacement credential or separate account review is needed for an already admitted monitored run. This does not grant new scope. On an actual provider denial or rate limit, stop. If a provider attempt is uncertain and no durable reply exists, reconcile without reissuing it. Do not turn on public ingress or put private inputs into the public runner.

## Historical controller notes (not launch instructions)

The original controller was built against public fictional inputs. Its reference policy uses a fixture oracle; that is a controller control, not a model score. Local controller checks do not prove the live binding or establish admission. The host binds exact source and fixture revisions, verifies outputs independently, and records uncertain or expired attempts without minting fresh budget or discarding progress. Read the actual run above before drawing conclusions from these earlier development notes.

## Durable checkpoint execution seam (2026-11-25)

`durable-session.mjs` binds mission identity and pinned fixture/controller blobs to a bounded checkpoint, validates accepted results against observed evidence, reserves before dispatch, requires owner-supplied admission, verifies every Git blob CAS write by readback, rejects stale replies, and exposes an explicitly non-authoritative session observation. It is transport-independent so existing CommandCenter CAS plumbing can be reused. It is not an authorization issuer. Trusted host admission must independently verify the encrypted compute placement, exact executor, one-use nonce and shared provider budget; the model must never provide admission or checkpoint state. The current review-workspace leases are UI editing leases and must not be used as execution grants.

`github_cas_control_receipt.json` records the actual repository-backed fictional checkpoint exercise at 12:19:58Z: four Git commits, two reserved attempts, one expired/uncertain attempt, old response rejected, rotation to the second task, revision 4 readback. The synthetic clock and fictional admission stub are deliberately controlled. No provider calls, no canonical private queue write, no live workforce claim. This supersedes the initial in-memory-only persistence limitation, at that point in the lineage; the monitored provider path above was established later. Do not use the public qualification checkpoint for private jobs. UI should project independently observed state and immutable receipt refs, not increment completion on a route read or an attempt.

## 2026-11-27 reusable one-turn bridge (MW-20261127140508660)

Added `one-turn.mjs`, `one-turn.test.mjs`, and `provider-hold.test.mjs` to the **existing** J11 session/controller. They connect a verified preexisting CommandCenter job/mission identity and independently bound budget+route admission to one allowed private-service fictional J11 selector, a single model turn, a durable compare-and-set checkpoint commit, and a sanitized result. They **do not** import a provider key, create a Worker, allow arbitrary prompts or authorize production dispatch. Source-only `runOneJ11Turn` must receive trusted `routeAdmitted`, `budgetAdmitted`, `serviceTurn`, `reserveTurn`, and `commitTurn` callbacks. No caller-supplied URL, model or provider token is supported.

The existing `durable-session.mjs` now has `holdProviderTurn` for a definite provider 429 or unavailable response, recording a terminal `PROVIDER_HELD` event through existing checkpoint CAS/readback. Uncertain or stale response does **not** create a successful model task or automatically retry. Validation refuses unrecognized terminal events/replay.

**Actual public offline CI:** [run 46014367158](https://github.com/XoticHaze/waterboys-fantasy-compute/actions/runs/46014367158) succeeded on exact branch; no provider requests, no private data, no credential injection. This workflow is source validation, not a live agent or model score. The corresponding Worker route implementation is public [research-compute-public- #2217](https://github.com/XoticHaze/research-compute-public-/pull/2217), public offline [run 46014410499](https://github.com/XoticHaze/research-compute-public-/actions/runs/46014410499) PASS. A separate read-only Fabric backend and card projector is on existing CommandCenter #1317/#1327 branches.

The dates and source references above are historical. Do not use the older V2 release or fictional checkpoint as authority for a new assignment.

## Dispatch fence after durable reservation

A lease can expire while route/budget checks or the independent checkpoint readback
are in flight. The host must wire `confirmDispatch` from `durable-session.mjs`
and a fresh trusted `preDispatchNow` to `runOneTurn`. This samples the clock
after rereading the same reservation blob and stops before calling the provider
if the reservation changed, expired, or cannot be verified. Expiration is
recorded via the existing CAS without a second reservation or budget refund.
It does not replace the Service Binding's independently enforced one-use permit
or make an external request and Git reservation atomic. An unverified clock,
provider crossing, or unrelated CAS response is not a completion.

## Lost checkpoint acknowledgement after one dispatched fictional turn

The existing checkpoint adapter can reconcile a lost acknowledgement after a
terminal result or definite provider hold. It performs one independent fixed-path
read only and requires the exact expected checkpoint plus the trusted readback's
`commit_sha` and `parent_blob_sha` matching the previous checkpoint blob. A host
that does not supply those independently observed metadata stays indeterminate.
An explicit conflict, stale or mismatched contents, missing commit metadata,
or changed predecessor never counts as a confirmed write. No reservation write,
new inference request, CAS retry, admission change or budget refund is allowed.
A thrown post-provider checkpoint callback returns a typed stop/reconcile receipt.
`checkpoint_write_reconciled` describes an observed durable write, not a second
turn, provider permission or successful task. The fault-injection regression uses
actual local atomic replacement around public fictional data, not Cloudflare,
NVIDIA inference, GitHub live execution or a scheduled production worker.

### Recovered checkpoint consistency

Recovery now derives observations, visits, completion evidence, leases and stop state from the existing event sequence before using the persisted progress view. A read may only add the exact observed fixture record for its task; accepted evidence must already be present in prior READ events. The revision equals the number of transitions, and the currently open lease, if any, must be the only one. The existing controller's historical checkpoint remains readable without migration.

A rejected reservation-stage read returns a typed reconcile stop, with no provider invocation or progress credited. This change neither adds credentials or admission nor enables a Worker, retries a reservation, or claims acceptance of live data. The private binding's one-use budget and independent install prerequisites remain unchanged.

## Historical release-baseline fingerprint

The original-account GitHub readback publishes only a derived `baseline_fingerprint` after confirming the live Worker and custody settings. Set the one repository Actions variable `NVIDIA_J11_BASELINE_FINGERPRINT` to the approved fingerprint. The existing one-use reviewed request must repeat it as `expected_predecessor_fingerprint`. Do not put version or deployment IDs in a public marker. If the variable differs from the reviewed marker or the authenticated live metadata, no write takes place. The release keeps the original deployment and version identities in a temporary private runner file and rechecks them immediately before the existing deploy command. The baseline is a concurrency guard, not a health claim or permission to roll back. This change creates no variable value, trigger, deployment, inference, or rollback.
