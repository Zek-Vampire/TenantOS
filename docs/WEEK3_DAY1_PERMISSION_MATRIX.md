# M3 · Day 1 permission matrix

## Approved design

Siddharth policy.js at e5820ee is the seed reference. Each entry below belongs to exactly one catalogue resource. There are 20 unique keys. Each column shows explicit initial grants. Member is provisional. Role names, flags, JWT claims and these tables never establish live permission.

| Resource | Canonical identifiers | Owner | Admin | Manager | Viewer | Member |
|---|---|---|---|---|---|---|
| Users | users.read, users.invite, users.update, users.remove | all four | all four | read | read | none |
| Roles | roles.read, roles.create, roles.update, roles.delete, roles.assign | all five | all five | read | read | none |
| Projects | projects.read, projects.create, projects.update, projects.delete | all four | all four | read, create, update | read | none |
| Branding | branding.read, branding.update | both | both | none | none | none |
| Billing | billing.read, billing.update | both | both | none | none | none |
| Audit | audit_logs.read | read | read | none | none | none |
| Tenant settings | tenant_settings.read, tenant_settings.update | both | both | read | read | none |

### Exact seed arrays

```json
{
  "owner": [
    "users.read",
    "users.invite",
    "users.update",
    "users.remove",
    "roles.read",
    "roles.create",
    "roles.update",
    "roles.delete",
    "roles.assign",
    "projects.read",
    "projects.create",
    "projects.update",
    "projects.delete",
    "branding.read",
    "branding.update",
    "billing.read",
    "billing.update",
    "audit_logs.read",
    "tenant_settings.read",
    "tenant_settings.update"
  ],
  "admin": [
    "users.read",
    "users.invite",
    "users.update",
    "users.remove",
    "roles.read",
    "roles.create",
    "roles.update",
    "roles.delete",
    "roles.assign",
    "projects.read",
    "projects.create",
    "projects.update",
    "projects.delete",
    "branding.read",
    "branding.update",
    "billing.read",
    "billing.update",
    "audit_logs.read",
    "tenant_settings.read",
    "tenant_settings.update"
  ],
  "manager": [
    "users.read",
    "roles.read",
    "projects.read",
    "projects.create",
    "projects.update",
    "tenant_settings.read"
  ],
  "viewer": [
    "users.read",
    "roles.read",
    "projects.read",
    "tenant_settings.read"
  ],
  "member": []
}
```

Owner and Admin differ through protected ownership operations. There is one role key per membership, no hierarchy, no wildcard and no automatic bypass. Custom roles start with [] and require explicit local grants. Unknown roles have no inferred grants. Preserve existing Member login, profile, refresh, session and membership behavior. Never migrate Member to Viewer. Confirm workspace and project needs before finalizing the Member seed.

## Existing demo and route visibility

The following describes fresh mockDb.js data. Persisted demo edits can change it. The nine mock keys are the four users keys, roles.read, roles.assign, roles.manage, branding.update and billing.read. Only roles.manage lies outside the canonical catalogue. The twelve missing canonical keys are roles.create, roles.update, roles.delete, all four projects keys, branding.read, billing.update, audit_logs.read and both tenant_settings keys.

| Demo role | Grants | Visible protected modules beyond dashboard |
|---|---|---|
| Admin | All nine mock keys | /users, /roles, /settings, /billing |
| Manager | users.read, users.invite, users.update, users.remove, roles.read, roles.assign, branding.update | /users, /roles, /settings |
| Viewer | users.read, roles.read | /users, /roles |
| Billing Manager (custom) | users.read, billing.read | /users, /billing |

The demo does not seed Owner or Member as separate system roles. The seed Manager has fewer member and branding privileges than the demo Manager. The dashboard and account shell require authentication, independent of granular permissions. Current live users, including Owner and Admin, get no granular access to the four mapped modules. If the approved seed grants are actually returned in a future authorized response, the **current** route predicates would show all four to Owner/Admin, Users and Roles to Manager/Viewer, and none to Member. This is a design comparison only.

## Control decisions for a future authorized snapshot

| Surface | Existing gate | Required presentation decision |
|---|---|---|
| Role list and inspection | /roles uses roles.read | Check roles.read independently. Do not require write access to inspect. Permission catalogue access remains unresolved. |
| Create | demo roles.manage + mocks + custom_roles enabled | roles.create, new unique key, empty grants |
| Edit metadata | same composite demo gate | roles.update on an active custom role, immutable key, current revision |
| Edit grants | same gate, replaces key array | At least roles.update plus approved delegation constraints. Require complete authorized associations. Add and remove separately. |
| Delete | same gate, custom only | roles.delete, active custom role, confirmation and current revision. Server checks references. |
| Assign role | users.read page, roles.assign control | Require roles.assign independently. Only eligible active memberships and active target roles. No ordinary ownership changes or self-escalation. |
| Team table and invites | users.read and separate users.invite | Read never enables invite. Invitation authorization and selectable roles require approval. |
| Member status and removal | users.update with mocks, users.remove for removal | Do not equate identity writes with membership suspension or removal. Wait for explicit business rules. |
| Settings and flags | branding.update controls both | Distinguish branding.read from branding.update. No live flag gate approved. Tenant settings are a different resource. |
| Billing and reporting | billing.read | No automatic billing.update, usage export or analytics authority. |
| Projects, audit, tenant settings | No dedicated mapped routes | Catalogue entries alone add no page or transport. |

Never translate roles.manage to all writes. Never let an absent permission key fall through to an unrestricted control. For system roles disable metadata, grants and delete even when a write permission exists. Keep these target rules separate from existing mock behavior.

**Proposed only** — members.suspend, members.remove, permissions.read, feature_flags.read, feature_flags.update, usage_analytics.read and dashboard.read. None is approved. Existing demo surfaces are preserved. Feature flags advanced_analytics, custom_roles, api_webhooks and audit_logs describe product availability, never authority. Pending decisions include delegation ceilings, last administrator, Member compatibility, invite scope, catalogue reads and separation of membership from identity actions.
