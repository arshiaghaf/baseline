# Profile history

An older build can verify the event history but does not preserve the newer
lifetime aggregates when it saves. A subsequent newer build starts from retained
details and labels totals as a lower bound. Operations no longer in those
details cannot be reconstructed.

Deduplication covers retained event IDs, not an all-time ledger. Replaying an
event after its detail ages out can count it again. Aggregates cannot establish
which individual events contributed to them.

For limits, unavailable signing secrets, verification and downgrade semantics see
[profile history tests](../ElectronTests/profileStatsCompatibility.test.ts)
and [lifetime aggregate tests](../ElectronTests/profileStatsLifetime.test.ts).
