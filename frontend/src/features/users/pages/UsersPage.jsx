import { assignable } from '../../roles/rolePolicy.js';
import { isConflictOrStaleError, rbacErrorMessage } from '../../roles/rbacContract.js';
import { orderMembers } from '../orderMembers';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import FilterChips from '../../../components/FilterChips.jsx';
import { Button, Badge } from '../../../components/Primitives.jsx';
import { useSearchParams } from 'react-router-dom';
import ConfirmDialog from '../../../components/ConfirmDialog.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import Icon from '../../../components/Icon.jsx';
import InviteUserDialog from '../components/InviteUserDialog.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useToast } from '../../../components/ToastProvider.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { formatDate, formatMemberCount } from '../../../utils/format.js';
import { rolesService } from '../../roles/services/roles.service.js';
import { usersService } from '../services/users.service.js';
import useDialogFocus from '../../../hooks/useDialogFocus.js';

const STATUS_BADGE = { active: 'success', invited: 'warning', suspended: 'danger' };
const ALLOWED_STATUSES = new Set(['', 'active', 'invited', 'suspended']);
const ALLOWED_SORT_FIELDS = new Set(['name', 'role', 'status', 'lastActive', 'last-active', 'lastActiveAt']);
const PAGE_SIZES = [5, 10, 25];

function initialsFor(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0].toUpperCase()).join('') || '?';
}

function makeViewId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function normalizeSavedView(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = typeof value.id === 'string' && value.id.trim() ? value.id.trim() : '';
  const name = typeof value.name === 'string' ? value.name.trim().slice(0, 60) : '';
  if (!id || !name) return null;
  const status = ALLOWED_STATUSES.has(value.status) ? value.status : '';
  const role = typeof value.role === 'string' ? value.role.trim().slice(0, 80) : '';
  const sortField = ALLOWED_SORT_FIELDS.has(value.sortField) ? value.sortField : 'name';
  const sortDirection = value.sortDirection === 'ascending' || value.sortDirection === 'descending'
    ? value.sortDirection
    : '';
  const pageSize = PAGE_SIZES.includes(value.pageSize) ? value.pageSize : 10;
  const createdAt = Number.isFinite(value.createdAt) ? value.createdAt : Date.now();
  return { id, name, status, role, sortField, sortDirection, pageSize, createdAt };
}

// Only the status is shareable. Keep names and email searches out of history.
export function UsersRoute() {
  const [params, navigate] = useSearchParams();
  const requested = params.get('status');
  const status = Object.hasOwn(STATUS_BADGE, requested) ? requested : '';
  function changeStatus(next) {
    const updated = new URLSearchParams(params);
    if (next) updated.set('status', next);
    else updated.delete('status');
    navigate(updated);
  }
  return <UsersPage filter={status} onFilter={changeStatus} />;
}

export default function UsersPage({ filter, onFilter } = {}) {
  const { slug, usingMocks } = useTenant();
  const { user: currentUser } = useAuthContext();
  const canUpdate = usePermission('users.update') && usingMocks;
  const toast = useToast();
  const canInvite = usePermission('users.invite');
  const canAssign = usePermission('roles.assign');
  const canRemove = usePermission('users.remove');

  const [pending, setPending] = useState(null);
  const [pendingRoleChange, setPendingRoleChange] = useState(null);
  const searchRef = useRef(null);
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim(), searchInput.trim() ? 300 : 0);
  const [localFilter, setLocalFilter] = useState('');
  const statusFilter = filter ?? localFilter;
  const setStatusFilter = onFilter ?? setLocalFilter;
  const [roleFilter, setRoleFilter] = useState('');
  const [sortField, setSortField] = useState('name');
  const [sortDirection, setSortDirection] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [rowError, setRowError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [detailUser, setDetailUser] = useState(null);
  const detailRef = useRef(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [savedViews, setSavedViews] = useState([]);
  const [selectedView, setSelectedView] = useState('');
  const [saveViewName, setSaveViewName] = useState('');

  const latestUsersRef = useRef([]);
  const canUpdateRef = useRef(canUpdate);
  canUpdateRef.current = canUpdate;
  const slugRef = useRef(slug);
  const actorRef = useRef(currentUser?.email);
  slugRef.current = slug;
  actorRef.current = currentUser?.email;

  const savedViewsKey = `tenantos.savedViews.users.${usingMocks ? 'demo' : 'live'}.${slug}.${currentUser?.email || 'anonymous'}`;

  useDialogFocus({ open: Boolean(detailUser), containerRef: detailRef, onClose: () => setDetailUser(null) });

  const loader = useCallback(
    async (signal) => {
      const [users, roles] = await Promise.all([
        usersService.getUsers({ search, status: statusFilter, tenantSlug: slug, signal }),
        canAssign || canInvite ? rolesService.getRoles(slug, { signal }) : { items: [] },
      ]);
      return { users, roles };
    },
    [slug, search, statusFilter, canAssign, canInvite]
  );

  const { data, status, error, reload } = useApiResource(loader, [slug, search, statusFilter, canAssign, canInvite]);

  const member = pending && pending.slug === slug && pending.actor === currentUser?.email
    ? data?.users.items.find(item => item.id === pending.id && item.email === pending.email &&
      item.status === pending.status && item.email !== currentUser?.email)
    : null;
  const removing = pending?.action === 'remove';

  function requestConfirmation(user, action) {
    setPending({ id: user.id, email: user.email, status: user.status, slug, actor: currentUser?.email, action });
  }

  function confirmChange() {
    setPending(null);
    if (!member || busyId || status !== 'ready') return;
    searchRef.current?.focus();
    if (removing && canRemove) {
      return updateMember(member, () => usersService.removeUser(member.id, slug), 'Membership removed.');
    }
    if (!removing && canUpdate && member.status === 'active') {
      return updateMember(member, () => usersService.updateMembership(member.id, 'suspended', slug),
        'Membership suspended.');
    }
  }

  async function updateMember(user, operation, message) {
    if (busyId || user.email === currentUser?.email) return;
    const requestSlug = slug;
    const requestActor = currentUser?.email;
    setRowError(null);
    setBusyId(user.id);
    try {
      const result = await operation();
      if (slugRef.current !== requestSlug || actorRef.current !== requestActor) return;
      if (!result?.ok && result?.user?.id !== user.id) throw new Error('Change was not confirmed.');
      toast.notify(message);
      reload();
    } catch (err) {
      if (slugRef.current !== requestSlug || actorRef.current !== requestActor) return;
      if (isConflictOrStaleError(err)) reload();
      setRowError(rbacErrorMessage(err));
    } finally {
      if (slugRef.current === requestSlug && actorRef.current === requestActor) setBusyId(null);
    }
  }

  function changeRole(user, roleId) {
    if (!canAssign || busyId || bulkBusy) return;
    const current = data.roles.items.find(role => role.id === user.roleId);
    const target = data.roles.items.find(role => role.id === roleId);
    if (!current || !target) {
      setRowError(rbacErrorMessage({ code: 'ROLE_NOT_FOUND' }));
      reload();
      return;
    }
    if (target.id === current.id) return;
    if (current.key === 'owner' || target.key === 'owner') {
      setRowError(rbacErrorMessage({ code: 'ROLE_PROTECTED' }));
      return;
    }
    if (user.status !== 'active') {
      setRowError(rbacErrorMessage({ code: 'MEMBERSHIP_INACTIVE' }));
      return;
    }
    if (!assignable(current) || !assignable(target) || user.id === currentUser?.id || user.email === currentUser?.email) {
      setRowError(rbacErrorMessage({ code: 'INSUFFICIENT_AUTHORITY' }));
      return;
    }
    setRowError(null);
    setPendingRoleChange({
      userId: user.id,
      name: user.name,
      email: user.email,
      status: user.status,
      currentRole: { id: current.id, name: current.name, key: current.key, isSystem: current.isSystem },
      targetRole: {
        id: target.id,
        name: target.name,
        key: target.key,
        description: target.description || '',
        isSystem: target.isSystem,
      },
      slug,
      actor: currentUser?.email,
    });
  }

  function confirmRoleChange() {
    const request = pendingRoleChange;
    setPendingRoleChange(null);
    if (!request || busyId || bulkBusy || status !== 'ready') return;
    if (request.slug !== slug || request.actor !== currentUser?.email) return;
    const freshMember = data?.users.items.find((item) => item.id === request.userId);
    const freshCurrent = data?.roles.items.find((role) => role.id === freshMember?.roleId);
    const freshTarget = data?.roles.items.find((role) => role.id === request.targetRole.id);
    if (
      !canAssign ||
      !freshMember ||
      freshMember.status !== 'active' ||
      freshMember.id === currentUser?.id ||
      freshMember.email === currentUser?.email ||
      !freshCurrent ||
      !freshTarget ||
      freshCurrent.key !== request.currentRole.key ||
      !assignable(freshCurrent) ||
      !assignable(freshTarget)
    ) {
      setRowError(rbacErrorMessage({ code: 'MEMBERSHIP_ROLE_CONFLICT' }));
      reload();
      return;
    }
    return updateMember(
      freshMember,
      () => usersService.updateUserRole(freshMember.id, freshTarget.id, slug, freshCurrent.key),
      `Role updated to ${freshTarget.name} for ${freshMember.email}.`
    );
  }

  function toggleMembership(user) {
    if (!canUpdate) return;
    if (user.status === 'active') return requestConfirmation(user, 'suspend');
    if (user.status === 'suspended') {
      return updateMember(user, () => usersService.updateMembership(user.id, 'active', slug),
        'Membership activated.');
    }
  }

  const filtered = Boolean(search || statusFilter || roleFilter);
  const settled = status === 'ready' && search === searchInput.trim();
  function clearFilters() {
    setSearchInput('');
    if (statusFilter) setStatusFilter('');
    setRoleFilter('');
    searchRef.current?.focus();
  }

  // Load and validate saved views from browser-local storage.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(savedViewsKey);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) {
        setSavedViews([]);
        return;
      }
      const valid = parsed.map(normalizeSavedView).filter(Boolean);
      setSavedViews(valid);
    } catch {
      setSavedViews([]);
    }
  }, [savedViewsKey]);

  function persistSavedViews(next) {
    setSavedViews(next);
    try {
      localStorage.setItem(savedViewsKey, JSON.stringify(next));
    } catch {
      /* storage blocked: views remain in memory for this page view */
    }
  }

  function applySavedView(viewId) {
    const view = savedViews.find((item) => item.id === viewId);
    if (!view) return;
    setStatusFilter(view.status || '');
    setRoleFilter(view.role || '');
    setSortField(view.sortField || 'name');
    setSortDirection(view.sortDirection || '');
    setPageSize(view.pageSize || 10);
    setSelectedView(view.id);
    setPage(1);
  }

  function createSavedView() {
    const name = saveViewName.trim();
    if (!name) return;
    const view = {
      id: makeViewId(),
      name: name.slice(0, 60),
      status: statusFilter,
      role: roleFilter,
      sortField,
      sortDirection,
      pageSize,
      createdAt: Date.now(),
    };
    persistSavedViews([...savedViews, view]);
    setSaveViewName('');
    setSelectedView(view.id);
  }

  function renameSavedView() {
    if (!selectedView) return;
    const name = saveViewName.trim();
    if (!name) return;
    persistSavedViews(savedViews.map((view) =>
      view.id === selectedView ? { ...view, name: name.slice(0, 60) } : view
    ));
    setSaveViewName('');
  }

  function deleteSavedView() {
    if (!selectedView) return;
    persistSavedViews(savedViews.filter((view) => view.id !== selectedView));
    setSelectedView('');
  }

  // Reset and clamp pagination when filters or loaded data change.
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, roleFilter, sortField, sortDirection, pageSize, data]);

  useEffect(() => {
    const dialog = detailRef.current;
    if (!dialog) return;
    if (detailUser && !dialog.open) dialog.showModal();
    if (!detailUser && dialog.open) dialog.close();
  }, [detailUser]);

  const baseUsers = data?.users.items || [];
  latestUsersRef.current = baseUsers;

  // Clear selection and pending confirmations on context, permission, filter, sort or page changes.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [slug, currentUser?.email, canUpdate, canRemove, search, statusFilter, roleFilter,
    sortField, sortDirection, page, pageSize]);

  useEffect(() => {
    setPendingRoleChange(null);
    setPending(null);
    setRowError(null);
  }, [slug, currentUser?.email]);

  // Drop selected IDs that disappeared after a data refresh or belong to the current user.
  useEffect(() => {
    setSelectedIds((previous) => {
      if (!previous.size) return previous;
      const currentEmail = currentUser?.email;
      const next = new Set();
      for (const user of baseUsers) {
        if (user.email !== currentEmail && previous.has(user.id)) next.add(user.id);
      }
      return next.size === previous.size ? previous : next;
    });
  }, [baseUsers, currentUser?.email]);
  const roleFilteredUsers = useMemo(() => {
    if (!roleFilter) return baseUsers;
    return baseUsers.filter((user) => user.roleId === roleFilter || user.role === roleFilter);
  }, [baseUsers, roleFilter]);

  const sortedUsers = useMemo(
    () => orderMembers(roleFilteredUsers, sortDirection, sortField),
    [roleFilteredUsers, sortDirection, sortField]
  );

  const totalPages = Math.max(1, Math.ceil(sortedUsers.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * pageSize;
  const visibleUsers = sortedUsers.slice(pageStart, pageStart + pageSize);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const roleNameById = useMemo(
    () => new Map((data?.roles.items || []).map((role) => [role.id, role.name])),
    [data]
  );
  const selectedRoleName = roleFilter ? (roleNameById.get(roleFilter) || roleFilter) : '';

  const activeFilters = useMemo(() => {
    const filters = [];
    if (statusFilter) filters.push({ id: 'status', label: 'Status · ' + statusFilter });
    if (roleFilter) filters.push({ id: 'role', label: 'Role · ' + selectedRoleName });
    if (searchInput.trim()) filters.push({ id: 'search', label: 'Search · ' + searchInput.trim() });
    return filters;
  }, [statusFilter, roleFilter, selectedRoleName, searchInput]);

  function removeFilter(id) {
    if (id === 'status') setStatusFilter('');
    else if (id === 'role') setRoleFilter('');
    else if (id === 'search') setSearchInput('');
    searchRef.current?.focus();
  }

  const selectedVisibleEligible = visibleUsers.filter((user) => user.email !== currentUser?.email);
  const allVisibleSelected = selectedVisibleEligible.length > 0 &&
    selectedVisibleEligible.every((user) => selectedIds.has(user.id));

  function toggleSelected(userId) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  function selectVisibleEligible() {
    setSelectedIds(new Set(selectedVisibleEligible.map((user) => user.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function runBulk(targetStatus) {
    if (bulkBusy) return;
    if (targetStatus === 'suspended' && !window.confirm('Suspend the selected members?')) return;
    const selectedUsers = visibleUsers.filter((user) => selectedIds.has(user.id) && user.email !== currentUser?.email);
    const eligible = selectedUsers.filter((user) =>
      targetStatus === 'suspended' ? user.status === 'active' : user.status === 'suspended'
    );
    if (!eligible.length) return;

    const contextSlug = slug;
    const contextActor = currentUser?.email;
    setBulkBusy(true);
    setBulkResult(null);
    let success = 0;
    let failed = 0;
    let unconfirmed = 0;
    let stopped = 0;

    const requiredStatus = targetStatus === 'suspended' ? 'active' : 'suspended';
    for (let index = 0; index < eligible.length; index += 1) {
      if (!canUpdateRef.current || slug !== contextSlug || currentUser?.email !== contextActor) {
        stopped = eligible.length - index;
        break;
      }
      const target = eligible[index];
      const current = latestUsersRef.current.find((user) =>
        user.id === target.id && user.email === target.email
      );
      if (!current || current.status !== requiredStatus || current.email === currentUser?.email) {
        stopped = eligible.length - index;
        break;
      }
      try {
        const result = await usersService.updateMembership(target.id, targetStatus, slug);
        if (result?.ok || result?.user?.id === target.id) success += 1;
        else unconfirmed += 1;
      } catch (err) {
        failed += 1;
        setRowError(err.message);
      }
    }

    setBulkBusy(false);
    setBulkResult({ targetStatus, success, failed, unconfirmed, stopped, total: eligible.length });
    setSelectedIds(new Set());
    reload();
  }

  const filteredCount = sortedUsers.length;
  const memberCount = data?.users.items.length || 0;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="eyebrow">Team {usingMocks && '(demo)'}</div>
          <h2 className="page__title">Users</h2>
          <p className="page__subtitle">Invite people and give each one a role.</p>
        </div>
        {canInvite ? (
          <Button onClick={() => setDialogOpen(true)}>
            <Icon name="plus" size={16} />
            Invite user
          </Button>
        ) : null}
      </div>

      {rowError ? (
        <div className="alert" role="alert">
          <Icon name="alertCircle" size={16} />
          <span>{rowError}</span>
        </div>
      ) : null}

      {bulkResult ? (
        <div className="alert" role="status">
          <Icon name={bulkResult.failed || bulkResult.unconfirmed ? 'alertCircle' : 'checkCircle'} size={16} />
          <span>
            {bulkResult.targetStatus === 'suspended' ? 'Suspend' : 'Activate'} results:
            {' '}{bulkResult.success} succeeded, {bulkResult.failed} failed, {bulkResult.unconfirmed} unconfirmed
            {bulkResult.stopped ? `, ${bulkResult.stopped} not sent` : ''}.
            {bulkResult.failed || bulkResult.unconfirmed || bulkResult.stopped
              ? ' Review the members and retry if needed.'
              : ''}
          </span>
        </div>
      ) : null}

      <div className="card card--flush users-card" data-scroll-reveal="up">
        <div className="table-toolbar" data-scroll-reveal="item">
          <div className="search-field">
            <Icon name="search" size={16} className="search-field__icon" />
            <input
              ref={searchRef}
              type="search"
              placeholder="Search name or email"
              aria-label="Search users"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <div className="select-field">
            <Icon name="layers" size={15} className="select-field__icon" />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="invited">Invited</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
          <div className="select-field">
            <Icon name="shield" size={15} className="select-field__icon" />
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
            >
              <option value="">All roles</option>
              {(data?.roles.items || []).map((role) => (
                <option key={role.id} value={role.id}>{role.name}</option>
              ))}
            </select>
          </div>
          <div className="select-field">
            <span className="select-field__icon" aria-hidden="true">⇅</span>
            <select aria-label="Sort by" value={sortField} onChange={(event) => setSortField(event.target.value)}>
              <option value="name">Name</option>
              <option value="role">Role</option>
              <option value="status">Status</option>
              <option value="lastActiveAt">Last active</option>
            </select>
          </div>
          <div className="select-field">
            <span className="select-field__icon" aria-hidden="true">↕</span>
            <select aria-label="Sort direction" value={sortDirection} onChange={(event) => setSortDirection(event.target.value)}>
              <option value="">Default order</option>
              <option value="ascending">Ascending</option>
              <option value="descending">Descending</option>
            </select>
          </div>
          <div className="select-field">
            <Icon name="bookmark" size={15} className="select-field__icon" />
            <select
              aria-label="Saved views"
              value={selectedView}
              onChange={(event) => {
                const value = event.target.value;
                setSelectedView(value);
                if (value) applySavedView(value);
              }}
            >
              <option value="">Saved views</option>
              {savedViews.map((view) => (
                <option key={view.id} value={view.id}>{view.name}</option>
              ))}
            </select>
          </div>
          <input
            className="input"
            aria-label="Saved view name"
            placeholder="View name"
            value={saveViewName}
            onChange={(event) => setSaveViewName(event.target.value)}
            maxLength={60}
          />
          <Button variant="secondary" onClick={createSavedView} disabled={!saveViewName.trim()}>
            Save view
          </Button>
          <Button variant="secondary" onClick={renameSavedView} disabled={!selectedView || !saveViewName.trim()}>
            Rename
          </Button>
          <Button variant="ghost" onClick={deleteSavedView} disabled={!selectedView}>
            Delete view
          </Button>
          {activeFilters.length ? (
            <FilterChips
              filters={activeFilters}
              onRemove={removeFilter}
              onClear={clearFilters}
            />
          ) : Boolean(searchInput || statusFilter || roleFilter || search) && (
            <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
          )}
          <span className="table-toolbar__meta" role="status" aria-atomic="true">
            {settled && data ? formatMemberCount(filteredCount) : ''}
          </span>
        </div>

        <div className="saved-views__note" aria-live="polite">
          Saved views are stored in this browser only.
        </div>

        {selectedIds.size > 0 && (canUpdate || canRemove) ? (
          <div className="bulk-toolbar" role="toolbar" aria-label="Bulk member actions">
            <span className="bulk-toolbar__count">{selectedIds.size} selected</span>
            <Button variant="secondary" onClick={selectVisibleEligible}>Select visible</Button>
            <Button variant="ghost" onClick={clearSelection}>Clear selection</Button>
            {canUpdate ? (
              <>
                <Button variant="secondary" disabled={bulkBusy} onClick={() => runBulk('suspended')}>
                  Suspend selected
                </Button>
                <Button variant="secondary" disabled={bulkBusy} onClick={() => runBulk('active')}>
                  Activate selected
                </Button>
              </>
            ) : null}
          </div>
        ) : null}

        <div className="card__body">
          <StateFeedback
            status={status}
            error={error}
            onRetry={reload}
            skeleton
            isEmpty={Boolean(data) && baseUsers.length === 0}
            emptyTitle={filtered ? 'No users match these filters' : 'No members yet'}
            emptyDescription={filtered ? 'Change the search, status or role filter.' : undefined}
            emptyAction={filtered && (
              <button type="button" className="btn" onClick={clearFilters}>Show all members</button>
            )}
            loadingLabel="Loading users…"
          >
            {data ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      {(canUpdate || canRemove) ? (
                        <th scope="col" className="table__select">
                          <input
                            type="checkbox"
                            aria-label="Select all visible eligible members"
                            checked={allVisibleSelected}
                            onChange={(event) => {
                              if (event.target.checked) selectVisibleEligible();
                              else clearSelection();
                            }}
                          />
                        </th>
                      ) : null}
                      <th scope="col" aria-sort={sortField === 'name' ? (sortDirection || 'none') : 'none'}>User</th>
                      <th scope="col" aria-sort={sortField === 'role' ? (sortDirection || 'none') : 'none'}>Role</th>
                      <th scope="col" aria-sort={sortField === 'status' ? (sortDirection || 'none') : 'none'}>Status</th>
                      <th scope="col" aria-sort={sortField === 'lastActiveAt' ? (sortDirection || 'none') : 'none'}>Last active</th>
                      <th scope="col" className="table__actions">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleUsers.map((user) => (
                      <tr key={user.id} className={selectedIds.has(user.id) ? 'is-selected' : ''}>
                        {(canUpdate || canRemove) ? (
                          <td className="table__select" data-label="Select">
                            {user.email !== currentUser?.email ? (
                              <input
                                type="checkbox"
                                aria-label={`Select ${user.email}`}
                                checked={selectedIds.has(user.id)}
                                onChange={() => toggleSelected(user.id)}
                              />
                            ) : null}
                          </td>
                        ) : null}
                        <td data-label="User">
                          <div className="user-cell">
                            <span className="user-avatar user-avatar--soft" aria-hidden="true">
                              {initialsFor(user.name)}
                            </span>
                            <div className="user-cell__text">
                              <div className="user-cell__name">{user.name}</div>
                              <div className="user-cell__email">{user.email}</div>
                            </div>
                          </div>
                        </td>
                        <td data-label="Role">
                          {canAssign && user.id !== currentUser?.id && user.email !== currentUser?.email &&
                          user.status === 'active' && data.roles.items.some(r => r.id === user.roleId && assignable(r)) ? (
                            <select
                              className="table-select"
                              aria-label={`Role for ${user.email}`}
                              value={user.roleId}
                              disabled={Boolean(busyId) || bulkBusy}
                              onChange={(event) => changeRole(user, event.target.value)}
                            >
                              {data.roles.items.filter(assignable).map((role) => (
                                <option key={role.id} value={role.id}>
                                  {role.key ? `${role.name} (${role.key})` : role.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            user.role
                          )}
                        </td>
                        <td data-label="Status">
                          <Badge tone={STATUS_BADGE[user.status]} dot>{user.status}</Badge>
                        </td>
                        <td className="table__muted" data-label="Last active">
                          {user.lastActiveAt ? formatDate(user.lastActiveAt) : 'Never'}
                        </td>
                        <td className="table__actions" data-label="Actions">
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => setDetailUser(user)}
                          >
                            Details
                          </button>
                          {canUpdate && user.email !== currentUser?.email && user.status !== 'invited' && (
                            <button type="button" className="btn" disabled={Boolean(busyId) || bulkBusy}
                              onClick={() => toggleMembership(user)}>
                              {user.status === 'active' ? 'Suspend' : 'Activate'}
                            </button>
                          )}
                          {canRemove && user.email !== currentUser?.email ? (
                            <button
                              type="button"
                              className="icon-btn icon-btn--danger"
                              disabled={Boolean(busyId) || bulkBusy}
                              onClick={() => requestConfirmation(user, 'remove')}
                              aria-label={`Remove ${user.email}`}
                              title="Remove from workspace"
                            >
                              <Icon name="trash" size={16} />
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </StateFeedback>
        </div>

        {sortedUsers.length > pageSize ? (
          <div className="pagination" role="navigation" aria-label="Member pages" data-scroll-reveal="up">
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={currentPage <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              Previous
            </button>
            <span className="pagination__status" role="status" aria-live="polite">
              Page {currentPage} of {totalPages}
            </span>
            <span className="pagination__range">
              {pageStart + 1}–{Math.min(pageStart + pageSize, sortedUsers.length)} of {sortedUsers.length}
            </span>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            >
              Next
            </button>
            <select
              aria-label="Page size"
              value={pageSize}
              onChange={(event) => setPageSize(Number(event.target.value))}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>{size} per page</option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {member && status === 'ready' && (removing ? canRemove : canUpdate) && (
        <ConfirmDialog
          title={removing ? 'Remove member?' : 'Suspend access?'}
          action={removing ? 'Remove member' : 'Suspend access'}
          onCancel={() => setPending(null)}
          onConfirm={confirmChange}
        >
          <p><strong>{member.email}</strong> · {slug}</p>
          <p>{removing
            ? 'This removes membership in this workspace only. Returning requires a new invitation.'
            : 'This member loses access to this workspace until you activate their membership again.'}</p>
        </ConfirmDialog>
      )}

      {pendingRoleChange && pendingRoleChange.slug === slug && pendingRoleChange.actor === currentUser?.email && canAssign && (
        <ConfirmDialog
          title="Confirm role change?"
          action="Assign role"
          onCancel={() => setPendingRoleChange(null)}
          onConfirm={confirmRoleChange}
        >
          <p>
            <strong>{pendingRoleChange.name}</strong> ({pendingRoleChange.email}) · {slug}
          </p>
          <p>
            Current role: <strong>{pendingRoleChange.currentRole.name}</strong>{' '}
            <code>{pendingRoleChange.currentRole.key}</code>
          </p>
          <p>
            Proposed role: <strong>{pendingRoleChange.targetRole.name}</strong>{' '}
            <code>{pendingRoleChange.targetRole.key}</code>
            {pendingRoleChange.targetRole.isSystem === false ? ' (custom role)' : ' (system role)'}
          </p>
          {pendingRoleChange.targetRole.description ? (
            <p className="muted">{pendingRoleChange.targetRole.description}</p>
          ) : null}
          <p className="muted">
            Changing this member’s role updates their workspace access in this demo session only. Server-side authorization remains authoritative in live mode.
          </p>
        </ConfirmDialog>
      )}

      {detailUser ? (() => {
        const detailRole = data?.roles.items.find((role) => role.id === detailUser.roleId) || null;
        const canReassignDetail = Boolean(
          canAssign &&
            detailUser.status === 'active' &&
            detailUser.id !== currentUser?.id &&
            detailUser.email !== currentUser?.email &&
            assignable(detailRole)
        );
        return (
          <dialog
            ref={detailRef}
            className="member-detail"
            aria-labelledby="member-detail-title"
            onClose={() => setDetailUser(null)}
          >
            <h2 id="member-detail-title">Member details</h2>
            <dl className="detail-list">
              <div className="detail-list__row"><dt>Name</dt><dd>{detailUser.name}</dd></div>
              <div className="detail-list__row"><dt>Email</dt><dd>{detailUser.email}</dd></div>
              <div className="detail-list__row"><dt>Role</dt><dd>{detailRole?.name || detailUser.role}</dd></div>
              {detailRole?.key ? (
                <div className="detail-list__row"><dt>Role key</dt><dd><code>{detailRole.key}</code></dd></div>
              ) : null}
              {detailRole?.description ? (
                <div className="detail-list__row"><dt>Role description</dt><dd>{detailRole.description}</dd></div>
              ) : null}
              <div className="detail-list__row">
                <dt>Role assignment</dt>
                <dd>{canReassignDetail ? 'Eligible (demo)' : detailUser.status !== 'active' ? `Blocked (${detailUser.status} membership)` : detailUser.id === currentUser?.id ? 'Blocked (self)' : 'Restricted'}</dd>
              </div>
              <div className="detail-list__row"><dt>Status</dt><dd>{detailUser.status}</dd></div>
              {Number.isSafeInteger(detailUser.revision) ? (
                <div className="detail-list__row"><dt>Revision</dt><dd>{detailUser.revision}</dd></div>
              ) : null}
              <div className="detail-list__row">
                <dt>Last active</dt>
                <dd>{detailUser.lastActiveAt ? formatDate(detailUser.lastActiveAt) : 'Never'}</dd>
              </div>
            </dl>
            <div className="confirm-dialog__actions">
              <Button variant="secondary" onClick={() => setDetailUser(null)}>Close</Button>
            </div>
          </dialog>
        );
      })() : null}

      <InviteUserDialog
        open={canInvite && dialogOpen}
        roles={data?.roles.items.filter(assignable) || []}
        onClose={() => setDialogOpen(false)}
        onInvited={(user) => {
          toast.notify(`Demo invitation recorded for ${user?.email || 'the new teammate'}.`);
          reload();
        }}
      />
    </div>
  );
}
