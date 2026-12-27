# TenantOS Frontend Phase 5 Feature Matrix

Classification: LIVE = confirmed backend route; DEMO = mock/demo data; LOCAL = browser storage only; DERIVED = calculated from existing data; BLOCKED = no confirmed contract; UNAVAILABLE = not implemented.

## 5B Notification centre

| Feature | Classification | Storage | Notes |
| --- | --- | --- | --- |
| Notification trigger and unread count | DERIVED | none | Count from local notices. |
| Notification panel dialog | LOCAL | none | `role="dialog"`, `aria-modal="false"`. |
| Browser connectivity notices (offline/online) | LOCAL | not persisted | Transient; never stored. |
| Derived pending-invitation notice | DERIVED | allowlisted id only | From demo users. |
| Derived quota notice | DERIVED | allowlisted id only | From demo usage. |
| Read/dismissed state | LOCAL | `tenantos.notices.v1.<mode>.<tenant>.<account>` | Only `{version, read:[], dismissed:[]}` with allowlisted ids. |
| Mark all read / filters | LOCAL | same | All/Unread filter. |
| Server notification feed | BLOCKED | none | No endpoint. |

## 5C Guided onboarding

| Feature | Classification | Storage | Notes |
| --- | --- | --- | --- |
| Setup checklist | LOCAL | `tenantos.onboarding.v1.<mode>.<tenant>.<account>` | Demo migration from `tenantos.onboarding.<slug>`. |
| Guided tour (permission-aware steps) | LOCAL | `tenantos.tour.v1.<mode>.<tenant>.<account>` | `{version,status,step}` only. |
| Tour skip/finish/restart | LOCAL | same | Completion toast is honest (not server proof). |
| Tour target resolution | DERIVED | none | Skips missing targets. |

## 5D Brand Studio

| Feature | Classification | Storage | Notes |
| --- | --- | --- | --- |
| Workspace name / colours / logo URL | DEMO | mock branding service | Save requires `branding.update`. |
| Live preview (workspace/sign-in, desktop/mobile, light/dark) | LOCAL | none | Wrapper-level token overrides. |
| Contrast feedback (6 pairs) | DERIVED | none | Not a full accessibility test. |
| Validation (single alert, invalid field focus) | LOCAL | none | Hex must be 6-digit. |
| Unsaved changes / discard confirmation / beforeunload | LOCAL | none | Draft in component state. |
| Logo load failure fallback | LOCAL | none | Shows workspace initial. |

## 5E Preferences centre

| Feature | Classification | Storage | Notes |
| --- | --- | --- | --- |
| Theme | LOCAL | `tenantos.theme` | Existing toggle. |
| Table density (comfortable/compact) | LOCAL | `tenantos.preferences.v1.<mode>.<tenant>.<account>` | `{version,density,motion}`. |
| Reduce motion (user can only add reduction) | LOCAL | same | System `prefers-reduced-motion` always wins. |
| Dashboard layout reset | LOCAL | dashboard key | Resets to defaults. |
| Tour restart | LOCAL | tour key | Clears progress. |

## 5F Help centre

| Feature | Classification | Storage | Notes |
| --- | --- | --- | --- |
| Searchable topics | LOCAL | none | Permission-filtered. |
| Contextual topics for current page | DERIVED | none | From route + permissions. |
| Shortcut reference | LOCAL | none | 5+ shortcuts. |
| QuickJump integration | LOCAL | `tenantos.recentCommands.*` | Permission-filtered commands. |

## 5A Dashboard preferences

| Feature | Classification | Storage | Notes |
| --- | --- | --- | --- |
| Mode-scoped layout | LOCAL | `tenantos.dashboard.v1.<mode>.<tenant>.<account>` | Demo migrates valid legacy key once. |
| CSV export (billing) | DEMO | none | Real browser download verified. |

## Blocked items (no confirmed contract)

- Live notification feed, analytics, audit, directory, granular RBAC, logout-all, billing mutations.