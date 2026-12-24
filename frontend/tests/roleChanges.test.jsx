import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import RoleEditor from '../src/features/roles/components/RoleEditor.jsx';

const groups = [{
  resource: 'users', label: 'Users',
  permissions: [{ key: 'read', label: 'Read' }, { key: 'invite', label: 'Invite' }],
}];
const role = { name: 'Reviewer', permissions: ['read'] };

afterEach(cleanup);

it('shows both directions of a permission change and discards the draft on Cancel', () => {
  const { container } = render(<RoleEditor role={role} groups={groups} canEdit />);
  const [, read, invite] = screen.getAllByRole('checkbox');
  fireEvent.click(read);
  fireEvent.click(invite);
  expect(container.querySelector('summary').textContent).toContain('1 added, 1 removed');
  expect(Array.from(container.querySelectorAll('.role-changes li'), li => li.textContent))
    .toEqual(['Remove Users · Read', 'Grant Users · Invite']);
  fireEvent.click(screen.getByText('Cancel'));
  expect(container.querySelector('.role-changes')).toBeNull();
  expect(read.checked).toBe(true);
  expect(invite.checked).toBe(false);
  expect(role.permissions).toEqual(['read']);
});

it('returns focus to an empty name without submitting the role', () => {
  const save = vi.fn();
  const { container } = render(<RoleEditor groups={groups} canEdit onSave={save} />);
  fireEvent.submit(container.querySelector('form'));
  expect(document.activeElement.id).toBe('role-name');
  expect(save).not.toHaveBeenCalled();
});

it.each([{ canEdit: false }, { canEdit: true, saving: true }])(
  'prevents edits and submission with %o', props => {
    const save = vi.fn();
    const { container } = render(<RoleEditor {...props} groups={groups} role={role} onSave={save} />);
    expect(screen.getAllByRole('checkbox').every(input => input.disabled)).toBe(true);
    fireEvent.submit(container.querySelector('form'));
    expect(save).not.toHaveBeenCalled();
  }
);
