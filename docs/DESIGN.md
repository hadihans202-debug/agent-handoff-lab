# Design notes

## Scope and follow-ups

The request starts in a collection state. A structured follow-up replaces the proposed scope, increments its revision, and reruns the Support/Builder decision. It also restarts the 12-minute quiet window. Explicit start requires the current revision. Either start method freezes the same scope. An amendment after start is refused so a worker cannot expand the reviewed request during execution.

The routing rule is intentionally measurable. Small single-account jobs take the Support route, and batched or larger jobs take the Builder route. The thresholds and clock are fixtures for this project.

## Agent and tool boundary

The controller hands out a five-minute worker lease. For each unfinished item, the engine offers exactly its current tool and scoped account. The worker can choose among offered checkpoints. The engine still checks the active lease and the account on the requested operation.

A write uses the work item’s stable draft reference. A worker that expires after saving leaves the item at read-back, so the replacement worker advances from that checkpoint. The in-memory simulator makes these transitions sequentially. Durable storage and cross-process locking would be needed to run the same design with concurrent remote workers.

## Evidence and handoff

| Work | Evidence required by the simulator |
| --- | --- |
| Lookup | Account inspection |
| Workflow | Account inspection and a read-back matching its account, kind, units, and draft state |
| Page | Account inspection, matching read-back, and a passing simulated preview |

A blocked item stays visible at its failed tool. A partial handoff lists verified items separately from remaining work and leaves the job queued. A ready handoff closes the run only when every scoped item is verified and the lease has been released.

## Replay and checks

The source fixtures contain original fictional accounts and faults. An exported run has a scenario ID, commands and a snapshot. Import treats the snapshot as a convenience for readers and runs the commands through the same engine, which rejects invalid tool order and unauthorized lease use. Replaying synthetic commands never contacts a provider.

The evaluation includes stale confirmation, the quiet timer restarting after a follow-up, an unauthorized tool target, a skipped checkpoint, wrong read-back, failed preview, a partial handoff, and a lease expiring after the draft was saved. Each check reports an individual result. These are targeted synthetic checks of controller behavior.
