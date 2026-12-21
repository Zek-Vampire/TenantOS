'use strict';

function createTenantBrandingRepository({ TenantBranding }) {
  if (
    !TenantBranding ||
    typeof TenantBranding.findOne !== 'function'
  ) {
    throw new TypeError(
      'A valid TenantBranding model is required'
    );
  }

  async function findByTenantId(tenantId) {
    if (typeof tenantId !== 'string' || !tenantId.trim()) {
      throw new TypeError('A valid tenant ID is required');
    }

    const normalizedTenantId = tenantId.trim();

    const record = await TenantBranding.findOne({
      tenantId: normalizedTenantId,
    }).lean();

    if (!record) {
      return null;
    }

    if (
      record.tenantId !== undefined &&
      record.tenantId !== normalizedTenantId
    ) {
      const error = new Error(
        'Tenant branding record does not match the requested tenant'
      );

      error.code = 'INVALID_TENANT_BRANDING_RECORD';
      throw error;
    }

    return {
      tenantId: record.tenantId,
      branding: {
        displayName: record.branding?.displayName,
        primaryColor: record.branding?.primaryColor,
        secondaryColor: record.branding?.secondaryColor,
        logoUrl: record.branding?.logoUrl,
        supportEmail: record.branding?.supportEmail,
      },
    };
  }

  return { findByTenantId };
}

module.exports = {
  createTenantBrandingRepository,
};
