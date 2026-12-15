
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

    const record = await TenantBranding.findOne({
      tenantId: tenantId.trim(),
    }).lean();

    if (!record) {
      return null;
    }

    return {
      tenantId: String(record.tenantId),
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
