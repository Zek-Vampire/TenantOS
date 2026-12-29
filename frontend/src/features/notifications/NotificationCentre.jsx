import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/Icon.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { useAuthContext } from '../../contexts/AuthContext.jsx';
import { useTenant } from '../../hooks/useTenant.js';
import { useNotifications } from './NotificationContext.jsx';

const SOURCE_LABELS = {
  connectivity: 'This browser',
  quota: 'Usage',
  setup: 'Workspace',
  system: 'Local',
};

const TONE_ICONS = {
  warning: 'alertTriangle',
  success: 'checkCircle',
  info: 'info',
};

/** Topbar notification trigger and accessible local-notice dialog. */
export default function NotificationCentre() {
  const { notices, unreadCount, storageAvailable, markRead, markAllRead, dismiss } =
    useNotifications();
  const { can } = useAuthContext();
  const { tenantSearch } = useTenant();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const headingRef = useRef(null);
  const titleId = useId();

  useDialogFocus({
    open,
    containerRef: panelRef,
    initialFocusRef: headingRef,
    onClose: () => setOpen(false),
  });

  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const visible = filter === 'unread'
    ? notices.filter((notice) => !notice.read)
    : notices;

  return (
    <div className="notif" ref={rootRef}>
      <button
        type="button"
        className="icon-btn app-topbar__icon notif-trigger"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? titleId + '-panel' : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="bell" size={18} />
        {unreadCount > 0 ? (
          <span className="notif-trigger__count" aria-hidden="true">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          className="notif-panel"
          id={titleId + '-panel'}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          ref={panelRef}
        >
          <div className="notif-panel__head">
            <div>
              <h2 id={titleId} className="notif-panel__title" ref={headingRef} tabIndex={-1}>
                Notifications
              </h2>
              <p className="notif-panel__summary" aria-live="polite">
                {unreadCount > 0 ? `${unreadCount} unread` : 'No unread notices'} · Local notices
              </p>
            </div>
            <button
              type="button"
              className="icon-btn notif-panel__close"
              onClick={() => setOpen(false)}
              aria-label="Close notifications"
            >
              <Icon name="x" size={16} />
            </button>
          </div>

          <div className="notif-panel__tools">
            <div className="notif-filters" role="group" aria-label="Filter notifications">
              <button
                type="button"
                className="notif-filter"
                aria-pressed={filter === 'all'}
                onClick={() => setFilter('all')}
              >
                All ({notices.length})
              </button>
              <button
                type="button"
                className="notif-filter"
                aria-pressed={filter === 'unread'}
                onClick={() => setFilter('unread')}
              >
                Unread ({unreadCount})
              </button>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm notif-mark-all"
              onClick={markAllRead}
              disabled={unreadCount === 0}
            >
              <Icon name="checkCheck" size={14} />
              Mark all as read
            </button>
          </div>

          {visible.length ? (
            <ul className="notif-list">
              {visible.map((notice) => {
                const canUseAction =
                  notice.action && (!notice.action.permission || can(notice.action.permission));
                const unread = !notice.read;
                return (
                  <li key={notice.id} className={`notif-item${unread ? ' is-unread' : ''}`}>
                    <div className="notif-item__meta">
                      <span className="notif-item__icon" aria-hidden="true">
                        <Icon name={TONE_ICONS[notice.tone] || 'info'} size={15} />
                      </span>
                      <span className="notif-item__source">
                        {notice.label || SOURCE_LABELS[notice.source] || 'Local'}
                      </span>
                      {unread ? <span className="notif-item__unread">Unread</span> : null}
                    </div>
                    <h3 className="notif-item__title">{notice.title}</h3>
                    {notice.body ? <p className="notif-item__body">{notice.body}</p> : null}
                    <div className="notif-item__actions">
                      {canUseAction ? (
                        <Link
                          className="notif-item__link"
                          to={{ pathname: notice.action.to, search: tenantSearch }}
                          onClick={() => {
                            markRead(notice.id);
                            setOpen(false);
                          }}
                        >
                          {notice.action.label}
                          <Icon name="arrowRight" size={13} />
                        </Link>
                      ) : null}
                      {unread ? (
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => markRead(notice.id)}
                          aria-label={`Mark ${notice.title} as read`}
                        >
                          Mark as read
                        </button>
                      ) : (
                        <span className="notif-item__read">
                          <Icon name="check" size={13} />
                          Read
                        </span>
                      )}
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => dismiss(notice.id)}
                        aria-label={`Dismiss ${notice.title}`}
                      >
                        Dismiss
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="notif-empty">
              <span className="icon-plate icon-plate--muted" aria-hidden="true">
                <Icon name="bell" size={18} />
              </span>
              <strong>
                {filter === 'unread' && notices.length ? 'No unread notifications' : 'No notifications'}
              </strong>
              <p>
                {filter === 'unread' && notices.length
                  ? 'Every notice in this browser has been read.'
                  : 'Local notices about connectivity and workspace reminders appear here.'}
              </p>
              {filter === 'unread' && notices.length ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setFilter('all')}
                >
                  Show all notifications
                </button>
              ) : null}
            </div>
          )}

          <p className="notif-panel__note">
            Notices are created in this browser. No server notification feed is connected.
            {!storageAvailable ? ' Read and dismissed state applies to this page view only.' : ''}
          </p>
        </div>
      ) : null}
    </div>
  );
}
