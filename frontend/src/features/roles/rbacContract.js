import { ApiError } from '../../services/apiError.js';
import { validRevision } from './rolePolicy.js';

const ROLE_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;
const NON_EMPTY_ID_PATTERN = /^[^\s\x00-\x1f\x7f]{1,256}$/u;
const VALID_MEMBERSHIP_STATUSES = new Set(['active', 'suspended']);

/**
 * Live RBAC HTTP routes observed on origin/Godson (2a40498edacc4aa28eec5d737a53cd7b7d18d330).
 * These are CANDIDATE paths only — NOT approved shared contracts. Keep gated closed
 * until Godson, Siddharth, and Rojin reconcile DTOs, revisions, permission IDs,
 * permission removal, and current-user granular permissions.
 */
export const LIVE_RBAC_ENABLED = false;

export const CANDIDATE_RBAC_ENDPOINTS = Object.freeze({
  roles: '/api/v1/tenant/roles',
  roleDetail: (roleId) => `/api/v1/tenant/roles/${encodeURIComponent(String(roleId ?? ''))}`,
  permissions: '/api/v1/tenant/permissions',
  rolePermissions: (roleId) => `/api/v1/tenant/roles/${encodeURIComponent(String(roleId ?? ''))}/permissions`,
  memberships: '/api/v1/tenant/memberships',
  membershipDetail: (userId) => `/api/v1/tenant/memberships/${encodeURIComponent(String(userId ?? ''))}`,
});

export const RBAC_ERROR_MESSAGES = Object.freeze({
  MEMBERSHIP_ROLE_CONFLICT: 'This member’s role changed elsewhere. Reloaded the latest workspace records—review and choose a role again.',
  MEMBERSHIP_REVISION_CONFLICT: 'This membership was updated elsewhere. Reloaded the latest workspace records—review and confirm again.',
  ROLE_NOT_FOUND: 'The selected role is no longer available or active. Reloaded the role list.',
  MEMBERSHIP_NOT_FOUND: 'This membership could not be found in the current workspace. Reloaded the member list.',
  ROLE_PROTECTED: 'Protected roles (including owner) cannot be assigned or modified through this action.',
  MEMBERSHIP_INACTIVE: 'Suspended or inactive memberships cannot receive a role change.',
  INSUFFICIENT_AUTHORITY: 'Your current authority does not allow assigning this role.',
  PERMISSION_DENIED: 'You no longer have permission to perform this action.',
  INVALID_RBAC_INPUT: 'The role assignment request was invalid. Review the selected role and try again.',
  AUTHORIZATION_SERVICE_ERROR: 'The authorization service encountered an error. No changes were confirmed.',
  ROLE_IN_USE: 'This role is still assigned to one or more members (including suspended members). Reassign them before deleting.',
  ROLE_REVISION_CONFLICT: 'This role changed elsewhere. Review the latest record before saving again.',
  DUPLICATE_RECORD: 'A role with that key or name already exists.',
  RBAC_CONTRACT_PENDING: 'Live RBAC integration is not yet enabled. No network request was sent.',
});

const CONFLICT_RELOAD_CODES = new Set([
  'MEMBERSHIP_ROLE_CONFLICT',
  'MEMBERSHIP_REVISION_CONFLICT',
  'ROLE_NOT_FOUND',
  'MEMBERSHIP_NOT_FOUND',
  'MEMBERSHIP_INACTIVE',
  'ROLE_REVISION_CONFLICT',
]);

export function rbacErrorMessage(error, fallback = 'The change could not be confirmed. Review the current workspace state and try again.') {
  const code = error?.code;
  if (typeof code === 'string' && Object.hasOwn(RBAC_ERROR_MESSAGES, code)) {
    return RBAC_ERROR_MESSAGES[code];
  }
  if (error?.status === 401) return 'Your session expired. Sign in again before making changes.';
  if (error?.status === 403) return RBAC_ERROR_MESSAGES.PERMISSION_DENIED;
  if (typeof error?.message === 'string' && error.message.trim()) return error.message;
  return fallback;
}

export function isConflictOrStaleError(error) {
  return typeof error?.code === 'string' && CONFLICT_RELOAD_CODES.has(error.code);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function invalidResponse(message) {
  return new ApiError({
    status: 502,
    code: 'INVALID_RBAC_RESPONSE',
    message,
    retryable: false,
  });
}

/**
 * Strictly validates a candidate Role DTO observed in Godson's role.service.js:
 * `{ _id, key, name, description, isSystem, isActive, revision, deletedAt }`.
 * Never fabricates missing IDs, keys, permissions, or revisions.
 */
export function normalizeRoleDto(raw) {
  if (!isPlainObject(raw)) throw invalidResponse('Malformed role record.');
  const id = typeof raw._id === 'string' ? raw._id : typeof raw.id === 'string' ? raw.id : '';
  if (!NON_EMPTY_ID_PATTERN.test(id)) throw invalidResponse('Role record is missing a valid identifier.');
  if (typeof raw.key !== 'string' || !ROLE_KEY_PATTERN.test(raw.key)) {
    throw invalidResponse('Role record contains an invalid immutable key.');
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw invalidResponse('Role record is missing a display name.');
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    throw invalidResponse('Role record description is malformed.');
  }
  if (typeof raw.isSystem !== 'boolean' || typeof raw.isActive !== 'boolean') {
    throw invalidResponse('Role record flags are malformed.');
  }
  if (!validRevision(raw.revision)) {
    throw invalidResponse('Role record is missing a valid non-negative revision.');
  }
  if (raw.deletedAt !== undefined && raw.deletedAt !== null && (typeof raw.deletedAt !== 'string' || Number.isNaN(Date.parse(raw.deletedAt)))) {
    throw invalidResponse('Role record deletion timestamp is malformed.');
  }
  return {
    id,
    _id: id,
    key: raw.key,
    name: raw.name.trim(),
    description: raw.description ?? '',
    isSystem: raw.isSystem,
    isActive: raw.isActive,
    revision: raw.revision,
    deletedAt: raw.deletedAt ?? null,
    // Only include permissions if explicitly supplied as a validated string array.
    ...(Array.isArray(raw.permissions) && raw.permissions.every((p) => typeof p === 'string')
      ? { permissions: [...raw.permissions] }
      : {}),
  };
}

export function normalizeRoleListEnvelope(envelope) {
  const payload = isPlainObject(envelope) && envelope.success === true && isPlainObject(envelope.data)
    ? envelope.data
    : envelope;
  if (!isPlainObject(payload) || !Array.isArray(payload.roles)) {
    throw invalidResponse('Malformed role list response envelope.');
  }
  return payload.roles.map(normalizeRoleDto);
}

/**
 * Strictly validates a candidate Membership DTO observed in Godson's role.service.js:
 * `{ userId, role, status, revision? }`.
 * Does NOT assume email, displayName, or invitation fields exist.
 * Does NOT fabricate a revision if the backend omits it.
 */
export function normalizeMembershipDto(raw) {
  if (!isPlainObject(raw)) throw invalidResponse('Malformed membership record.');
  if (typeof raw.userId !== 'string' || !NON_EMPTY_ID_PATTERN.test(raw.userId)) {
    throw invalidResponse('Membership record is missing a valid userId.');
  }
  if (typeof raw.role !== 'string' || !ROLE_KEY_PATTERN.test(raw.role)) {
    throw invalidResponse('Membership record contains an invalid role key.');
  }
  if (!VALID_MEMBERSHIP_STATUSES.has(raw.status)) {
    throw invalidResponse('Membership record contains an invalid status.');
  }
  const hasRevision = Object.hasOwn(raw, 'revision') && raw.revision !== undefined;
  if (hasRevision && !validRevision(raw.revision)) {
    throw invalidResponse('Membership record contains an invalid revision.');
  }
  return {
    userId: raw.userId,
    role: raw.role,
    status: raw.status,
    ...(hasRevision ? { revision: raw.revision } : {}),
  };
}

export function normalizeMembershipListEnvelope(envelope) {
  const payload = isPlainObject(envelope) && envelope.success === true && isPlainObject(envelope.data)
    ? envelope.data
    : envelope;
  if (!isPlainObject(payload) || !Array.isArray(payload.memberships)) {
    throw invalidResponse('Malformed membership list response envelope.');
  }
  return payload.memberships.map(normalizeMembershipDto);
}

/**
 * Strictly validates the candidate GET /api/v1/tenant/permissions catalogue.
 * Flags `hasIds: false` when entries omit identifiers (Godson's current route
 * returns `{ key, resource, action }` without IDs, blocking safe `permissionIds` mutations).
 */
export function normalizePermissionCatalogueEnvelope(envelope) {
  const payload = isPlainObject(envelope) && envelope.success === true && isPlainObject(envelope.data)
    ? envelope.data
    : envelope;
  if (!isPlainObject(payload) || !Array.isArray(payload.permissions)) {
    throw invalidResponse('Malformed permission catalogue response envelope.');
  }
  const items = payload.permissions.map((item) => {
    if (!isPlainObject(item)) throw invalidResponse('Malformed permission catalogue entry.');
    if (typeof item.key !== 'string' || !item.key.trim()) {
      throw invalidResponse('Permission entry is missing a key.');
    }
    if (typeof item.resource !== 'string' || typeof item.action !== 'string') {
      throw invalidResponse('Permission entry is missing resource or action.');
    }
    const id = typeof item.id === 'string' && NON_EMPTY_ID_PATTERN.test(item.id)
      ? item.id
      : typeof item._id === 'string' && NON_EMPTY_ID_PATTERN.test(item._id)
        ? item._id
        : null;
    return {
      ...(id ? { id } : {}),
      key: item.key,
      resource: item.resource,
      action: item.action,
    };
  });
  return {
    items,
    hasIds: items.length > 0 && items.every((item) => typeof item.id === 'string'),
  };
}

/**
 * Formats the candidate membership assignment payload ONLY when caller explicitly
 * supplies a valid expectedRole and (optionally) backend-supplied expectedRevision.
 * Never fabricates revision values.
 */
export function buildMembershipAssignmentPayload({ roleKey, expectedRole, expectedRevision, includeStringRevision = false }) {
  if (typeof roleKey !== 'string' || !ROLE_KEY_PATTERN.test(roleKey)) {
    throw new ApiError({ status: 400, code: 'INVALID_RBAC_INPUT', message: RBAC_ERROR_MESSAGES.INVALID_RBAC_INPUT });
  }
  if (roleKey === 'owner') {
    throw new ApiError({ status: 403, code: 'ROLE_PROTECTED', message: RBAC_ERROR_MESSAGES.ROLE_PROTECTED });
  }
  if (typeof expectedRole !== 'string' || !ROLE_KEY_PATTERN.test(expectedRole)) {
    throw new ApiError({ status: 400, code: 'INVALID_RBAC_INPUT', message: RBAC_ERROR_MESSAGES.INVALID_RBAC_INPUT });
  }
  if (expectedRole === 'owner') {
    throw new ApiError({ status: 403, code: 'ROLE_PROTECTED', message: RBAC_ERROR_MESSAGES.ROLE_PROTECTED });
  }
  const payload = { role: roleKey, expectedRole };
  if (expectedRevision !== undefined) {
    if (!validRevision(expectedRevision)) {
      throw new ApiError({ status: 400, code: 'INVALID_RBAC_INPUT', message: RBAC_ERROR_MESSAGES.INVALID_RBAC_INPUT });
    }
    payload.expectedRevision = includeStringRevision ? String(expectedRevision) : expectedRevision;
  }
  return payload;
}

function assertLiveRbacEnabled() {
  if (!LIVE_RBAC_ENABLED) {
    throw new ApiError({
      status: 501,
      code: 'RBAC_CONTRACT_PENDING',
      message: RBAC_ERROR_MESSAGES.RBAC_CONTRACT_PENDING,
      retryable: false,
      source: 'live',
    });
  }
}

/**
 * Gated live RBAC adapter. Remains inert while `LIVE_RBAC_ENABLED` is false.
 * Never falls back to mocks.
 */
export const gatedLiveRbacAdapter = Object.freeze({
  enabled: LIVE_RBAC_ENABLED,
  listRoles: async () => { assertLiveRbacEnabled(); },
  listPermissions: async () => { assertLiveRbacEnabled(); },
  listMemberships: async () => { assertLiveRbacEnabled(); },
  assignRole: async () => { assertLiveRbacEnabled(); },
  removePermission: async () => {
    throw new ApiError({
      status: 501,
      code: 'RBAC_CONTRACT_PENDING',
      message: 'No approved HTTP permission-removal endpoint is available.',
      retryable: false,
      source: 'live',
    });
  },
});
