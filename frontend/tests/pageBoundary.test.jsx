import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PageBoundary from '../src/components/PageBoundary.jsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function BrokenPage() {
  throw new Error('sensitive fixture details');
}

it('contains a render failure without exposing exception text or replacing navigation', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<><nav>Workspace navigation</nav><PageBoundary><BrokenPage /></PageBoundary></>);
  expect(screen.getByRole('alert').textContent).not.toContain('sensitive fixture');
  expect(screen.getByRole('navigation')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy();
});

it('clears a failed page when the route key changes', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const view = render(<PageBoundary key="users"><BrokenPage /></PageBoundary>);
  expect(screen.getByRole('alert')).toBeTruthy();
  view.rerender(<PageBoundary key="dashboard"><h2>Usage</h2></PageBoundary>);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('heading').textContent).toBe('Usage');
});
