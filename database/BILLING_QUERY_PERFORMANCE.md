# TenantOS - Billing Query Performance Optimization

Date: 2026-12-31
Owner: Rojin Nadar
Branch: Rojin

## Objective

Optimize oldest-first discovery of unassigned usage records
without modifying the existing billing service contracts.

## Identified performance issue

The pending usage query filters by tenantId, metric
and batchId, then sorts by at and id.

The previous query plan examined multiple pending records
and required a blocking sorting operation.

## Implementation

Added the following compound UsageRecord index:

Index name: usage_pending_order

Fields:
- tenantId: 1
- metric: 1
- batchId: 1
- at: 1
- id: 1

Existing indexes, uniqueness constraints, repository operation
signatures and billing lifecycle rules remain unchanged.

## Benchmark results

Environment: Dedicated local MongoDB test container.

Synthetic workload:
- Total usage records: 30,000
- Pending usage records: 150

| Metric | Before | After |
| --- | --- | --- |
| Index keys examined | 150 | 1 |
| Documents examined | 150 | 1 |
| Execution time | 4 ms | 2 ms |
| Blocking sort | Present | Eliminated |

Automatic query planner selection with the additional
index examined one key and one document in 1 ms.

The optimized query returned the same oldest usage
record as the original query.

Document examination decreased by 99.33 percent
for the tested workload.

These are observed synthetic benchmark measurements,
not guaranteed production latency improvements.

## Permanent regression coverage

Added:
database/tests/integration/usage-query-performance.integration.test.js

Verified:
- Physical compound index creation.
- Oldest-first ordering.
- Deterministic ordering for matching timestamps.
- Tenant-specific query scope.
- Historical usage scan avoidance.
- Absence of a blocking sort in the hinted query.
- Identical results from optimized, automatic and
  natural-scan queries.

## Test results

- Focused performance regression: 5/5 passed.
- Existing billing regression: 74/74 passed.
- Complete database regression: 721/721 passed.
- Failed tests: 0.
- Skipped tests: 0.
- Complete regression duration: 69731.152 ms.

The focused tests are included within the complete regression
and should not be counted again.

## Compatibility and limitations

No backend, frontend or billing service signatures changed.

The additional index introduces storage and write-maintenance
overhead in exchange for more efficient pending usage discovery.

This work does not redesign the usage summary contract
or implement durable synchronization discovery cursors.

Production-scale load testing and combined application
verification remain separate tasks.

## Status

Query optimization implemented and verified using
real MongoDB integration tests.
