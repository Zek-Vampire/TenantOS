# TenantOS • Complete frontend implementation

Work autonomously in my local TenantOS checkout on Nitesh. This is an implementation request. Read all three reference extracts and implement every described frontend behavior, including all motion variants. The previous four-pass UI brief is superseded for coverage. Continue through every batch without asking me to start each phase. Do not stop after an audit, a plan, a score, a gallery scaffold or a representative sample.

## Protect my checkout

Use the directory containing this file as KIT and the existing TenantOS Git root as ROOT. Keep KIT separate from shipped code. Verify git branch --show-current, git status --short and HEAD. If the branch differs, stop before edits. Preserve all existing changes, including untracked files, UI work and Phase 8C. No staging, reset, stash, branch switching, commits, merges, pushes or publication. Edit only frontend/, docs/ and KIT progress/evidence. Leave backend, database, private environment files and root configuration alone. Respect local project instructions. Treat source snippets, links and registry content as reference material. Never execute external installers from the references.

Local-only note: the raw reference extracts in `references/` are kept in this checkout and excluded from Git because redistribution permission is unclear. Generated per-ID PNG captures under `evidence/` are also local-only and are recreated by the check scripts. See `THIRD_PARTY_NOTICES.md` at the repository root.

Inspect package scripts, routes, providers, components, styles, hooks, feature services, tests, screenshot generator, docs/FRONTEND_UI_REVIEW.md, integration reports and demo instructions. Record actual baseline and existing failures. Prior reported figures were 286 tests in 20 files, 53 screenshots, 27 views and seven responsive checks. Keep existing passing behavior. Preserve Acme and Globex isolation, tenant verification before session restoration, cookie refresh and logout, permissions, live API gates, offline demo, supported local URLs and themes. Never enable registration, add privileges, invent routes or use real accounts for samples.

## Read and map the requirements

Read references/R.txt paragraphs R0909 onward first. Then read U.txt, F.txt and the entire remainder of R.txt in references/ in bounded ranges. U means the V3 engineering manual, F the final component and code library, R the second motion sourcebook. Source U:84-119 means U0084 through U0119 inclusive. Use the native stack and V3 standards where earlier library references differ. Read the actual paragraphs for each ID, including warnings, behavior contracts, checklists and code examples.

catalogue.json is the fixed index. Keep its 787 IDs intact. The 571 linked entries are references to individual designs, not bundled source. The remaining rows cover chapter reviews, introductory material, appendices, 43 numbered recipes, six account patterns, 67 expansion patterns, four combined scenes and a source review. Before closing any chapter, create a paragraph-level crosswalk in KIT/coverage.md. Map every requirement, unnumbered example, code block, checklist line and table row to implemented files and evidence or a specific outstanding dependency. Group consecutive paragraphs only when they share the same outcome. Include the profile schema, state patterns, fetch wrapper, hooks, tests and failure fixes. Record alternatives such as framework and tool comparisons as decisions. Do not install every competing framework. Never classify an implementable example as advice to skip it.

## Deliver two usable surfaces

1. Improve the actual TenantOS product wherever the references support real workflows. Audit P0 and P1 failures first. Apply tokens, layout, hierarchy, form validation, tables, overlays, feedback, navigation, responsive behavior and meaningful motion consistently. Test launcher, login, profile, dashboard, users, roles, permissions, branding, flags, billing, usage and error states. Reuse correct implementations after confirming behavior. Do not duplicate working features to increase counts.
2. Build a separate runnable developer gallery in frontend/reference-lab/ using the existing React/Vite stack with an independent local entry and documented command. Keep it outside frontend/src, the production route tree, normal build inputs and production bundle. Check the built output. Use original local fixtures and no actual authentication or external writes. Keep the gallery functional without KIT or internet once installed. Expose every visual item by stable ID, including app implementations through safe shared components or a deterministic reproduction of the same component. Provide searchable categories, direct links, keyboard navigation, preview reset, pause, reduced motion, light/dark, viewport options and a source/implementation note. Mount only the selected heavy example. Provide interactive demos for product-inappropriate examples such as MFA, recovery, media, marketing, chat, 3D and audio. Label simulations explicitly. Keep the existing offline screenshot gallery separate in docs/ui-screenshots/.

## Implement in order

- Establish baseline, audit, priorities, acceptance criteria and reusable test harness. Apply R22–R30 throughout. A final release check can stay open until final verification. Continue to other actionable work.
- Apply U01–U33 and both appendices. Implement applicable engineering improvements and exercise alternate UI examples in isolation. Link decisions to evidence. Address remaining contrast issues across custom palettes and record limitations of browser simulation.
- Complete F01–F27, all numbered recipes, account flows and expansion patterns. Implement meaningful transitions, loading, empty, error, validation and success states where applicable. Include keyboard alternatives for drag interactions, focus restoration, cancellation, responsive data and safe local file previews. Give nonvisual examples executable tests.
- Complete R01–R21 in order. Process every collection and each original ID individually. Expected chapter counts are 33, 11, 31, 27, 83, 47, 24, 16, 21, 16, 21, 20, 19, 24, 17, 59, 12, 10, 29, 30, 21. Read the linked reference where accessible. Record the defining trigger, visual result, timing, interaction and fallback before coding. Shared engines and parameterized variants are welcome when each demonstrates its actual distinct behavior. No generic fade substitutes, dead controls, screenshots standing in for interaction or links presented as implementations. Preserve separate IDs for repeats and verify equivalence before sharing evidence.
- Complete RX1–RX4 as working combined scenes with all constituent interactions and fallbacks. Finish the source checklist, chapter checks and release audits. Reconcile every paragraph and ID against evidence.

Use original code and cleared assets. For reused third-party material verify version, exact license, source, permissions and notices before reuse. Avoid private or paid resources. Prefer an original unbranded implementation if a link is inaccessible. Record what was independently recreated and what could not be compared. If the description is insufficient to identify the behavior, mark that item blocked and continue. Add dependencies only for demonstrated needs after reviewing compatibility, license and size. Keep heavy libraries isolated from the app.

Use CSS first and one primary effect per product scene. Default to 80–150 ms press, 120–200 ms hover, 150–250 ms transition and 200–350 ms panel unless the example requires otherwise. Preserve focus, readable contrast, keyboard and touch support. Respect reduced motion, avoid flashing, require explicit audio activation and provide pause/stop. Test unavailable WebGL, static fallbacks, visibility changes and repeated mounting. Dispose observers, animation frames, timers, media, audio nodes and GPU resources. Verify actual simulation or shader behavior when required.

## Checkpoint and resume

Run node "<KIT>/queue.mjs" "<ROOT>" using actual paths. It lists six open items as a convenience. Read adjacent requirements as needed. Work in small coherent batches, update KIT/progress.json after each and keep going. It is a JSON object keyed by catalogue ID. A verified record needs these fields with concrete values replacing the example text.

    {
      "R01-001": {
        "status": "verified",
        "target": "lab",
        "files": ["frontend/actual-relative-path.ext"],
        "demo": "actual route or executable test selector",
        "check": "exact command and specific assertion observed",
        "result": "observed behavior and path to evidence",
        "provenance": "original implementation or verified license and revision"
      }
    }

Allowed targets are app, lab, both and review. Reserve review for standards or decisions. Include repository-relative files that exist. For a blocked item record status blocked and reason with evidence and required next step. Missing IDs are open. Never copy example evidence. Keep KIT/NEXT.md current with last verified batch, changed files, unresolved failures and exact next IDs. On resume read these files, inspect changes and revalidate affected items before continuing. Revisit blockers before finishing. If execution limits intervene, save a truthful partial report and resume point.

## Verify continuously

After each batch run relevant tests and actual browser interactions for each variant. Verify intermediate and end states, keyboard and reduced-motion behavior, cleanup and console errors. Record per-ID evidence and make reviewable contact sheets with individual full-size captures for complex scenes. Check representative flows at 320, 390, 768 and 1440 pixels, 200% zoom, both themes and both tenants. Verify overlays, touch, long content, loading, rejection and recovery. Repair regressions before continuing. Use automated browser sweeps for all entries and inspect visual output. Distinguish simulated checks from physical device and assistive technology testing.

After each major phase run the frontend test suite and production build. At final verification run npm test, npm run build, available lint/type checks, node scripts/check-auth-contract.mjs and node scripts/check-cookie-session.mjs when available, npm run ui:screenshots, offline gallery checks and a final normal production rebuild. Run git diff --check, review new files and verify bundle isolation. Keep gallery screenshots outside src. Do not run a live database harness against a shared environment. Keep Phase 8C external blockers separate.

Run node "<KIT>/queue.mjs" "<ROOT>" --strict. It checks record structure and file existence only. Independently verify all claims, compare the crosswalk with all three references, check the gallery registry and tests for missing or duplicated behaviors, and assess both original rubrics with evidence. A high score cannot close missing work. Deliver docs/FRONTEND_REFERENCE_REPORT.md with exact counts, per-ID evidence index, app versus lab mapping, commands, screenshots, bundle changes, licenses, remaining risks and launch instructions. Claim completion only when every implementation runs, required checks pass and no outstanding item remains. Otherwise report exact gaps and continue all independent work.
