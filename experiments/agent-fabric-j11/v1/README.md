# J11 durable session qualification (public fictional)
Controller-only initial implementation of CommandCenter #1206 J11. Run `node --test experiments/agent-fabric-j11/v1/session.test.mjs` from repository root. The reference policy deliberately uses the fixture oracle; it is a controller control, never an inference score. No network, real node details, credentials, model code execution, or deployment are present.

The outer runner must bind the exact fixture/source revision, atomically persist each revision using the existing claim/checkpoint owner before external calls, enforce cumulative account-wide request/token entitlement and reconcile uncertain provider attempts. The controller emits a bounded model-visible request with goal, observed evidence, allowed route IDs and typed actions; the fixture and its oracle must not be sent to the model. The host independently verifies submissions against the gold fixture and retains the first accepted result. Expired attempts consume their reserved budget. A new session may not invent fresh budget or discard previous progress. Deadline/attempt limit with unfinished work means incomplete, not terminal success. This in-memory transition module and JSON round-trip are not yet durable cross-process CAS or an admitted live worker. It has no provider adapter and grants no activation or private-input authority.

Next use the existing private Service Binding with a fixed versioned public-fictional J11 route and independently admitted budget; preserve diagnostics default-off, exact release binding, one-use receipts and no generic prompt proxy. Start one bounded call/task and then an interrupted seven-task session. Existing WaterBoys #94 remains a distinct owner-reviewed V2 release. Do not create another model gateway.

## Durable checkpoint execution seam (2026-11-25)

`durable-session.mjs` binds mission identity and pinned fixture/controller blobs to a bounded checkpoint, validates accepted results against observed evidence, reserves before dispatch, requires owner-supplied admission, verifies every Git blob CAS write by readback, rejects stale replies, and exposes an explicitly non-authoritative session observation. It is transport-independent so existing CommandCenter CAS plumbing can be reused. It is not an authorization issuer. Trusted host admission must independently verify the encrypted compute placement, exact executor, one-use nonce and shared provider budget; the model must never provide admission or checkpoint state. The current review-workspace leases are UI editing leases and must not be used as execution grants.

`github_cas_control_receipt.json` records the actual repository-backed fictional checkpoint exercise at 12:19:58Z: four Git commits, two reserved attempts, one expired/uncertain attempt, old response rejected, rotation to the second task, revision 4 readback. The synthetic clock and fictional admission stub are deliberately controlled. No provider calls, no canonical private queue write, no live workforce claim. This supersedes the initial in-memory-only persistence limitation, but the actual CommandCenter transport/placement binding and provider adapter remain to be admitted. Do not use the public qualification checkpoint for private jobs. UI should project independently observed state and immutable receipt refs, not increment completion on a route read or an attempt.

## 2026-11-27 reusable one-turn bridge (MW-20261127140508660)

Added `one-turn.mjs`, `one-turn.test.mjs`, and `provider-hold.test.mjs` to the **existing** J11 session/controller. They connect a verified preexisting CommandCenter job/mission identity and independently bound budget+route admission to one allowed private-service fictional J11 selector, a single model turn, a durable compare-and-set checkpoint commit, and a sanitized result. They **do not** import a provider key, create a Worker, allow arbitrary prompts or authorize production dispatch. Source-only `runOneJ11Turn` must receive trusted `routeAdmitted`, `budgetAdmitted`, `serviceTurn`, `reserveTurn`, and `commitTurn` callbacks. No caller-supplied URL, model or provider token is supported.

The existing `durable-session.mjs` now has `holdProviderTurn` for a definite provider 429 or unavailable response, recording a terminal `PROVIDER_HELD` event through existing checkpoint CAS/readback. Uncertain or stale response does **not** create a successful model task or automatically retry. Validation refuses unrecognized terminal events/replay.

**Actual public offline CI:** [run 46014367158](https://github.com/XoticHaze/waterboys-fantasy-compute/actions/runs/46014367158) succeeded on exact branch; no provider requests, no private data, no credential injection. This workflow is source validation, not a live agent or model score. The corresponding Worker route implementation is public [research-compute-public- #2217](https://github.com/XoticHaze/research-compute-public-/pull/2217), public offline [run 46014410499](https://github.com/XoticHaze/research-compute-public-/actions/runs/46014410499) PASS. A separate read-only Fabric backend and card projector is on existing CommandCenter #1317/#1327 branches.

**Remaining true production seam:** source-review+release exact new Worker version while preserving the installed NVIDIA Secrets Store reference, disabled diagnostic default and private Service Binding; verify existing cumulative provider API/CLI free-only entitlement and one-use request/token reservation, then admit one exact task using the existing authorized public-fictional route, consume independent result and display real session receipts through the protected Fabric R4.x named projection. Existing R4.8 source and factory maintenance are independently held; none of the source CI installs it. Do not route actual private data through this fictional test or generic held A1 route. No automatic source merge or live model execution is authorized by this README.

## Provider entitlement verified against NVIDIA primary sources (2026-11-28)

NVIDIA's own NIM model reference still lists the exact model `poolside/laguna-xs-2.1` and its `https://integrate.api.nvidia.com/v1/chat/completions` API. A separate NVIDIA staff statement explains that **Build trial credits were replaced by model-specific rate limits, which NVIDIA does not publicly enumerate**. Do not assume a universal "40 RPM", a leftover credit pool, or transferable budget across concurrent Cloudflare, HAOS and CLI consumers. The active account-specific rate limit must be read from an authenticated account and reconciled with reservations/other consumers before `budgetAdmitted` can return true. A 429 remains terminal for this pass; never retry an indeterminate response.

Source: https://docs.api.nvidia.com/nim/reference/poolside-laguna-xs-2-1 and https://forums.developer.nvidia.com/t/request-more-4-000-credits-option-on-build-nvidia-com/344567/2 .

**Trial-use boundary:** NVIDIA explains that hosted API trial access is for evaluation/development and not for production operation. The Laguna model's potentially permissive *model license* is not authorization to run the *NVIDIA-hosted trial service* in production. All J11 tasks here remain fictional, bounded, non-production and with no real role admission. Future operational NVIDIA agents require separately verified hosting/license/subscription terms and explicit protected deployment admission. Source: https://forums.developer.nvidia.com/t/request-more-4-000-credits-option-on-build-nvidia-com/344567/4 .

**Release candidate (never a grant):** Isolated public Worker candidate `XoticHaze/research-compute-public-@e954bf5964a7d7d25888881d4894ce25400bf1ac` is exactly one commit over prior V2 source `7ff97c4982b32cf08900dea000dd269a1f9d8ff1`; it excludes unrelated visual-fixture source, and passed 155 existing tests plus 20 J11 tests in public no-provider run 46143876262. This controller branch carries `.github/workflows/nvidia-j11-v2-bound-source-release-r1.yml` for separately reviewed, exact-manifest promotion only. No trigger has been created, diagnostics stay OFF and original V2 continues serving until an authenticated, version-matched release is independently accepted.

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

## One editable release baseline (existing route)

The original-account GitHub readback publishes only a derived `baseline_fingerprint` after confirming the live Worker and custody settings. Set the one repository Actions variable `NVIDIA_J11_BASELINE_FINGERPRINT` to the approved fingerprint. The existing one-use reviewed request must repeat it as `expected_predecessor_fingerprint`. Do not put version or deployment IDs in a public marker. If the variable differs from the reviewed marker or the authenticated live metadata, no write takes place. The release keeps the original deployment and version identities in a temporary private runner file and rechecks them immediately before the existing deploy command. The baseline is a concurrency guard, not a health claim or permission to roll back. This change creates no variable value, trigger, deployment, inference, or rollback.
