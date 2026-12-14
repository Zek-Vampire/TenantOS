import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  canEdit: true,
  updateBranding: vi.fn(),
  reloadTenant: vi.fn(),
  tenant: {
    slug: 'acme',
    name: 'Acme Corporation',
    branding: {
      displayName: 'Acme Corporation',
      primaryColor: '#4f46e5',
      secondaryColor: '#0ea5e9',
      logoUrl: '',
    },
  },
}));

vi.mock('../src/hooks/useTenant.js', () => ({
  useTenant: () => ({
    tenant: state.tenant,
    slug: 'acme',
    baseDomain: 'tenantos.local',
    status: 'ready',
    error: null,
    reloadTenant: state.reloadTenant,
    updateBranding: state.updateBranding,
  }),
}));

vi.mock('../src/hooks/usePermission.js', () => ({
  usePermission: () => state.canEdit,
}));

const service = vi.hoisted(() => ({
  updateBranding: vi.fn(),
  getFeatureFlags: vi.fn(),
  toggleFeatureFlag: vi.fn(),
}));

vi.mock('../src/features/branding/services/branding.service.js', () => ({
  brandingService: service,
}));

import BrandingSettingsPage from '../src/features/branding/pages/BrandingSettingsPage.jsx';

async function renderPage() {
  render(<BrandingSettingsPage />);
  await waitFor(() => expect(screen.getByLabelText('Workspace name')).toBeTruthy());
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Save branding' }));
}

describe('BrandingSettingsPage validation (branding.validator.js rules)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.canEdit = true;
    service.getFeatureFlags.mockResolvedValue({ items: [] });
  });

  it('blocks an empty workspace name before the request', async () => {
    await renderPage();

    fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: '   ' } });
    submit();

    expect(screen.getAllByText('Enter a workspace name.').length).toBe(2);
    expect(service.updateBranding).not.toHaveBeenCalled();
  });

  it('rejects a colour that is not a 6-digit hex value', async () => {
    await renderPage();

    fireEvent.change(screen.getByLabelText('Primary color hex'), { target: { value: 'red' } });
    submit();

    expect(screen.getByText('Use a value like #4f46e5.')).toBeTruthy();
    expect(
      screen.getByText('Colors must be 6-digit hex values, like #4f46e5.')
    ).toBeTruthy();
    expect(service.updateBranding).not.toHaveBeenCalled();
  });

  it('saves the validator field name displayName and shows the persisted banner', async () => {
    service.updateBranding.mockResolvedValue({
      branding: {
        displayName: 'Acme Redesign',
        primaryColor: '#dc2626',
        secondaryColor: '#f59e0b',
        logoUrl: '',
      },
      tenant: { slug: 'acme' },
    });

    await renderPage();

    fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: 'Acme Redesign' } });
    fireEvent.change(screen.getByLabelText('Primary color hex'), { target: { value: '#dc2626' } });
    fireEvent.change(screen.getByLabelText('Secondary color hex'), { target: { value: '#f59e0b' } });
    submit();

    await waitFor(() => expect(service.updateBranding).toHaveBeenCalledTimes(1));
    const payload = service.updateBranding.mock.calls[0][0];
    expect(payload).toMatchObject({
      displayName: 'Acme Redesign',
      primaryColor: '#dc2626',
      secondaryColor: '#f59e0b',
      tenantSlug: 'acme',
    });
    expect(payload).not.toHaveProperty('workspaceName');
    expect(payload).not.toHaveProperty('tenantId');

    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Branding saved at'));
    expect(state.updateBranding).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'Acme Redesign', primaryColor: '#dc2626' })
    );
    expect(state.reloadTenant).toHaveBeenCalledWith({ quiet: true });
  });

  it('maps a backend field error onto the input', async () => {
    const error = Object.assign(new Error('Branding field primaryColor must be a hex colour'), {
      code: 'INVALID_BRANDING_RECORD',
      fieldErrors: { primaryColor: 'Use a value like #4f46e5.' },
    });
    service.updateBranding.mockRejectedValue(error);

    await renderPage();
    submit();

    await waitFor(() =>
      expect(screen.getAllByText('Use a value like #4f46e5.').length).toBeGreaterThan(0)
    );
  });

  it('hides the save button without branding.update', async () => {
    state.canEdit = false;
    await renderPage();

    expect(screen.queryByRole('button', { name: 'Save branding' })).toBeNull();
    expect(screen.getByLabelText('Workspace name').disabled).toBe(true);
  });
});
