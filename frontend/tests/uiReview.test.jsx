import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AppShell from '../src/components/AppShell.jsx';
import { ToastProvider, useToast } from '../src/components/ToastProvider.jsx';

vi.mock('../src/components/Sidebar.jsx', () => ({default: () => <nav />}));
vi.mock('../src/components/Topbar.jsx', () => ({default: () => <header />}));
vi.mock('../src/contexts/AuthContext.jsx', () => ({useAuthContext: () => ({})}));

afterEach(() => vi.useRealTimers());

it('skips navigation without routing', () => {
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppShell />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByText('Skip to content'));
  expect(document.activeElement).toBe(screen.getByRole('main'));
});

function Trigger() {
  const {notify} = useToast();
  return <button onClick={() => notify('Saved')}>Send</button>;
}

it('pauses until hover and focus both leave, preserving the remaining time', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  render(<StrictMode><ToastProvider><Trigger /></ToastProvider></StrictMode>);
  fireEvent.click(screen.getByText('Send'));
  const close = screen.getByLabelText('Dismiss notification');
  const tick = ms => act(() => vi.advanceTimersByTime(ms));
  tick(3000);
  fireEvent.mouseEnter(close.parentElement);
  act(() => close.focus());
  fireEvent.mouseLeave(close.parentElement);
  tick(6000);
  act(() => close.blur());
  tick(999);
  expect(screen.getByText('Saved')).toBeTruthy();
  tick(1);
  expect(screen.queryByText('Saved')).toBeNull();
});

it('protects focused toast on eviction and cleans up timers on unmount', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const scheduled = vi.spyOn(globalThis, 'setTimeout');
  const cleared = vi.spyOn(globalThis, 'clearTimeout');
  const view = render(<ToastProvider><Trigger /></ToastProvider>);
  const send = screen.getByText('Send');
  fireEvent.click(send);
  const first = screen.getByLabelText('Dismiss notification');
  act(() => first.focus());
  for (let i=0; i<6; i++) fireEvent.click(send);
  expect(screen.getAllByText('Saved')).toHaveLength(4);
  expect(document.activeElement).toBe(first);
  const timers = scheduled.mock.results.filter((_, i) => scheduled.mock.calls[i][1] === 4000);
  expect(timers.length).toBeGreaterThanOrEqual(7);
  const active = () => timers.filter(({value}) => !cleared.mock.calls.some(([id]) => id === value));
  expect(active()).toHaveLength(3);
  view.unmount();
  expect(active()).toHaveLength(0);
  vi.restoreAllMocks();
});

import UsersPage from '../src/features/users/pages/UsersPage.jsx';
import UsageTrend from '../src/features/dashboard/components/UsageTrend.jsx';
import { usersService } from '../src/features/users/services/users.service.js';

vi.mock('../src/hooks/useTenant.js', () => ({ useTenant: () => ({slug:'acme', usingMocks:true}) }));
vi.mock('../src/hooks/usePermission.js', () => ({ usePermission: () => false }));
vi.mock('../src/features/users/services/users.service.js', () => ({usersService:{getUsers:vi.fn()}}));

it('clears the status and pending query together and returns focus to search', async () => {
  usersService.getUsers.mockResolvedValue({items:[]});
  render(<UsersPage />);
  await screen.findByText('No members yet');
  const input = screen.getByLabelText('Search users');
  const status = screen.getByLabelText('Filter by status');
  fireEvent.change(status,{target:{value:'invited'}});
  await screen.findByText('No users match these filters');
  vi.useFakeTimers();
  fireEvent.change(input,{target:{value:'stale'}});
  await act(async () => fireEvent.click(screen.getByText('Clear filters')));
  await act(async () => vi.advanceTimersByTime(400));
  expect(input.value).toBe('');
  expect(status.value).toBe('');
  expect(document.activeElement).toBe(input);
  expect(usersService.getUsers.mock.calls.some(([q]) => q.search === 'stale')).toBe(false);
  expect(screen.getByText('No members yet')).toBeTruthy();
});

it('distinguishes failed member requests from empty results', async () => {
  usersService.getUsers.mockRejectedValueOnce(new Error('Unavailable'));
  render(<UsersPage />);
  expect((await screen.findByRole('alert')).textContent).toContain('Unavailable');
  expect(screen.queryByText('No members yet')).toBeNull();
});

it('matches the accessible daily table to the chart, preserving zero and missing values', () => {
  render(<UsageTrend usage={{daily:[{date:'2026-12-01',requests:2410},
    {date:'2026-12-02',requests:0},{date:'2026-12-03',requests:null}]}} />);
  fireEvent.click(screen.getByText('View usage data'));
  const table = screen.getByRole('table',{name:'Daily API requests'});
  expect(table.querySelector('th[scope=row]').textContent).toBe('Dec 1, 2026');
  expect([...table.querySelectorAll('td')].map(td=>td.textContent)).toEqual(['2,410','0','Unavailable']);
  const chart = screen.getByRole('group', {name:/Daily usage/});
  fireEvent.keyDown(chart,{key:'ArrowRight'});
  expect(chart.querySelector('[aria-live]').textContent).toBe('Dec 1, 2026: 2,410 requests');
  expect(chart.querySelectorAll('[role=status]')).toHaveLength(0);
});

it('retains the selected day after a touch ends until focus leaves', () => {
  render(<UsageTrend usage={{daily:[{date:'2026-12-01',requests:10}]}} />);
  const chart = screen.getByRole('img');
  vi.spyOn(chart,'getBoundingClientRect').mockReturnValue({width:300,left:0});
  fireEvent.pointerDown(chart,{pointerType:'touch',clientX:100});
  fireEvent.pointerOut(chart,{pointerType:'touch'});
  expect(document.querySelector('.chart-tooltip')?.textContent).toContain('10 requests');
  fireEvent.blur(chart.parentElement);
  expect(document.querySelector('.chart-tooltip')).toBeNull();
});
