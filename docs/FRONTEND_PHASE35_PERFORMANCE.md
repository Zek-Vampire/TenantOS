# TenantOS Frontend Phase 3.5 Performance

## Measured build baseline

Measured from `frontend/` with `npm run build` and `node reference-lab/audit-bundle.mjs`.

| Asset | Before | After | Delta |
| --- | ---: | ---: | ---: |
| Total production assets | 480,009 B | 481,242 B | +1,233 B |
| Entry JS raw | 301,913 B | 302,421 B | +508 B |
| Entry JS gzip | 94,455 B | 94,634 B | +179 B |
| CSS raw | 125,404 B | 125,657 B | +253 B |
| CSS gzip | 21,987 B | 21,994 B | +7 B |
| Modules | 108 | 108 | 0 |

The small growth comes from the Phase 3.5 source fixes, CSS token corrections/dialog styling and regression code outside production output. No dependency was added.

## Runtime work performed

- Reviewed confirmed Phase 3 hot paths:
  - `QuickJump` search filter/sort now normalizes accents; command lists are small.
  - `UsersPage` already uses `useMemo` for role filtering, sorting, role map and filter chips. Selection cleanup uses the existing loaded list.
  - `DashboardPage` activity filter/grouping runs on the demo activity list only.
  - Auth refresh and logout message handlers have bounded work; no retry loop was added.
- No confirmed runtime bottleneck required extra memoization, virtualization or lazy loading.
- Original `apiClient.refreshSession` in-flight deduplication and Web Lock behavior remain unchanged.

## Benchmark methodology and limits

- Benchmark fixtures with 100, 1,000 and 5,000 member records were NOT run.
- No React Profiler, long-task trace, Lighthouse score or frame timing was measured.
- No speedup is claimed.
- Browser checks (`audit-app.mjs`, reflow, engines, workflows) confirm functional behavior, not runtime benchmark numbers.
- If large live member lists are enabled later, profile sorting/filtering and DOM row count with representative data before adding virtualization.
