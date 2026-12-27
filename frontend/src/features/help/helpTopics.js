/**
 * Local help content built from implemented routes, permissions and features.
 * No fake support channel, contact address or response promise is included.
 */

export const SHORTCUTS = Object.freeze([
  { keys: 'Ctrl + K', action: 'Open the Find a page command palette' },
  { keys: '↑ / ↓', action: 'Move through commands or lists' },
  { keys: 'Enter', action: 'Open the selected command or action' },
  { keys: 'Esc', action: 'Close the open dialog, panel or tour step' },
  { keys: 'Tab / Shift + Tab', action: 'Move focus between controls' },
  { keys: 'Space', action: 'Toggle a focused switch or checkbox' },
]);

export const HELP_TOPICS = Object.freeze([
  {
    id: 'dashboard',
    title: 'Dashboard overview',
    summary: 'What the dashboard shows and which data is live or demo.',
    body: 'Dashboard statistics, activity, usage and subscription values are demonstration data. The workspace record and hostname come from the verified workspace response. Live workspaces without confirmed analytics show only the account overview.',
    section: 'Pages',
    route: '/dashboard',
    permission: null,
    keywords: 'home overview stats kpi activity health insights usage',
  },
  {
    id: 'layout',
    title: 'Customise the dashboard layout',
    summary: 'Show, hide and reorder dashboard widgets in this browser.',
    body: 'Use Edit layout to move widgets up or down and choose which ones are visible. Key metrics and workspace details always stay visible. Preferences stay in this browser and do not sync to other devices.',
    section: 'Pages',
    route: '/dashboard',
    permission: null,
    keywords: 'layout widgets reorder hide edit personalise',
  },
  {
    id: 'usage-chart',
    title: 'Usage chart and comparisons',
    summary: 'Read daily request readings and compare equal periods.',
    body: 'The chart shows only returned daily records. Choose a recorded window or a custom date range. Period comparison appears only when an equal, complete previous window exists with a non-zero total.',
    section: 'Pages',
    route: '/billing',
    permission: 'billing.read',
    keywords: 'chart range compare requests trend daily',
  },
  {
    id: 'report',
    title: 'Usage report and CSV export',
    summary: 'Filter daily requests and export a local CSV file.',
    body: 'The usage report filters returned daily records by date. Export runs in this browser and includes only the date and request count for the rows in view. Spreadsheet formula prefixes are neutralised.',
    section: 'Pages',
    route: '/billing',
    permission: 'billing.read',
    keywords: 'report export csv download date requests file',
  },
  {
    id: 'members',
    title: 'Members and invitations',
    summary: 'Search, filter and update workspace members in demo mode.',
    body: 'Users shows the member list for this workspace. Invite, role and status changes are demonstration operations and require the matching permission. A denied action shows an error instead of a success message.',
    section: 'Pages',
    route: '/users',
    permission: 'users.read',
    keywords: 'users members invite suspend activate status search filter',
  },
  {
    id: 'roles',
    title: 'Roles and permissions',
    summary: 'Review and edit role permissions.',
    body: 'Each member has one role. Roles lists system and custom roles. System roles cannot be renamed or deleted. Permission checks in the interface control display only; the server remains authoritative.',
    section: 'Pages',
    route: '/roles',
    permission: 'roles.read',
    keywords: 'roles permissions access groups custom',
  },
  {
    id: 'branding',
    title: 'Branding and feature flags',
    summary: 'Edit the workspace name, colours, logo preview and optional features.',
    body: 'Branding & features validates inputs before saving and shows a live preview that does not change the workspace until you save. Colour contrast feedback covers selected pairs only, not full accessibility.',
    section: 'Pages',
    route: '/settings',
    permission: 'branding.update',
    keywords: 'brand colours logo preview features flags name theme',
  },
  {
    id: 'preferences',
    title: 'Personal preferences',
    summary: 'Appearance, table density, motion and dashboard layout.',
    body: 'Preferences are saved in this browser for this workspace and account. Reduce motion adds to any system reduced-motion request and never overrides it. Each setting can be reset on its own.',
    section: 'Workspace',
    route: null,
    permission: null,
    keywords: 'preferences settings density compact motion reduce appearance theme dark light',
  },
  {
    id: 'notifications',
    title: 'Notifications',
    summary: 'Local notices shown in the notification centre.',
    body: 'Notifications are created in this browser from observed connectivity and available demonstration data. There is no server notification feed. Read and dismissed state stays in this browser.',
    section: 'Workspace',
    route: null,
    permission: null,
    keywords: 'notifications notices bell unread dismiss connectivity offline',
  },
  {
    id: 'tour',
    title: 'Guided tour',
    summary: 'Start or restart the guided walkthrough of working features.',
    body: 'The tour points to controls that exist for your role and skips missing or hidden targets. You can skip at any time. Tutorial progress is stored in this browser and does not prove server setup.',
    section: 'Workspace',
    route: null,
    permission: null,
    keywords: 'tour onboarding walkthrough guide tutorial restart',
  },
  {
    id: 'account',
    title: 'Account and session',
    summary: 'What the account menu shows and safe sign-out behaviour.',
    body: 'The account menu shows your account email, role label, verified workspace address and whether the session is demo or protected live. Sign out clears this tab immediately and notifies other tabs of the same workspace.',
    section: 'Workspace',
    route: null,
    permission: null,
    keywords: 'account session profile sign out logout workspace host device',
  },
  {
    id: 'shortcuts',
    title: 'Keyboard shortcuts',
    summary: 'Open dialogs, move through commands and close panels with the keyboard.',
    body: 'Ctrl+K opens Find a page. Escape closes the active dialog, panel or tour step. Use Tab to move focus and Enter or Space to activate controls. Focus returns to the control that opened a dialog.',
    section: 'Workspace',
    route: null,
    permission: null,
    keywords: 'keyboard shortcuts keys access tab escape enter',
  },
  {
    id: 'workspaces',
    title: 'Switch workspace',
    summary: 'Open the workspace launcher for the bare base domain.',
    body: 'Each workspace has its own address and isolated data. Use the workspace card in the sidebar to open the launcher. Preferences and progress are stored per workspace and account.',
    section: 'Workspace',
    route: null,
    permission: null,
    keywords: 'workspace switch launcher tenant address hostname',
  },
  {
    id: 'permissions',
    title: 'Permissions and access denied',
    summary: 'Why a page or control may be hidden or denied.',
    body: 'Pages and controls check the signed-in role permissions before they appear. If you open a page without access, the app shows an access denied message. The server still decides every live request.',
    section: 'Data and access',
    route: null,
    permission: null,
    keywords: 'permission denied forbidden role access hidden gated',
  },
  {
    id: 'demo-live',
    title: 'Demo and live mode',
    summary: 'How demonstration data differs from verified live data.',
    body: 'Demo mode uses local browser fixtures for analytics, members, roles, branding, feature flags and billing, and labels those values. Live mode shows only confirmed backend data. Demo changes never become live server changes.',
    section: 'Data and access',
    route: null,
    permission: null,
    keywords: 'demo live mock data boundary fixture verified',
  },
  {
    id: 'unavailable',
    title: 'Unavailable features',
    summary: 'Operations without a confirmed backend contract stay off.',
    body: 'Live notifications, audit retrieval, a global member directory, granular live permissions and sign-out on every device have no confirmed contract and are not enabled. The interface does not fake those results.',
    section: 'Data and access',
    route: null,
    permission: null,
    keywords: 'unavailable blocked audit directory logout all server notifications',
  },
]);

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function allowedByPermission(topic, can) {
  if (!topic.permission) return true;
  return typeof can === 'function' ? Boolean(can(topic.permission)) : true;
}

/** Topics that describe the current page, filtered by permission. */
export function contextualHelpTopics(pathname, { can } = {}) {
  return HELP_TOPICS.filter(
    (topic) => topic.route && topic.route === pathname && allowedByPermission(topic, can)
  );
}

/** Search and permission filter for the help centre. */
export function searchHelpTopics(query, { can } = {}) {
  const allowed = HELP_TOPICS.filter((topic) => allowedByPermission(topic, can));
  const normalized = normalizeText(query.trim());
  if (!normalized) return allowed;
  const terms = normalized.split(/\s+/).filter(Boolean);
  return allowed
    .map((topic) => {
      const haystack = normalizeText(
        [topic.title, topic.summary, topic.body, topic.keywords, topic.section].join(' ')
      );
      const title = normalizeText(topic.title);
      let score = 0;
      for (const term of terms) {
        if (title === term) score += 100;
        else if (title.startsWith(term)) score += 70;
        else if (title.includes(term)) score += 50;
        else if (haystack.includes(term)) score += 20;
        else return { topic, score: 0 };
      }
      return { topic, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((entry) => entry.topic);
}

export function searchShortcuts(query) {
  const normalized = normalizeText(query.trim());
  if (!normalized) return SHORTCUTS;
  const terms = normalized.split(/\s+/).filter(Boolean);
  return SHORTCUTS.filter((item) => {
    const haystack = normalizeText(`${item.keys} ${item.action}`);
    return terms.every((term) => haystack.includes(term));
  });
}
