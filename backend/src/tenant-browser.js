'use strict';

const cors = require('cors');
const { isSerializedOrigin } = require('./modules/tenant/frontend-origin');
const { ServiceError } = require('./utils/service-error');

function createTenantBrowser(runtime) {
  const allow = cors({ origin: true, credentials: true });
  async function matches(req, tenant) {
    const origin = req.headers.origin;
    if (!tenant?.slug || !isSerializedOrigin(origin)) return false;
    const { tenantService } = runtime.getTenantContainer();
    if (typeof tenantService?.allowsBrowserOrigin !== 'function') {
      throw new ServiceError({ code: 'SERVICE_CONFIGURATION_ERROR', message: 'Origin policy unavailable' });
    }
    return await tenantService.allowsBrowserOrigin(tenant.slug, origin, tenant.id) === true;
  }

  async function tenantCors(req, res, next) {
    res.vary('Origin');
    if (await matches(req, req.tenantContext)) return allow(req, res, next);
    next();
  }

  // Recheck after registry resolution. CORS alone cannot stop cookie writes.
  async function validateOrigin(req, res, next) {
    if (req.tenant?.id && req.tenant.status === 'active' &&
        req.tenant.slug === req.tenantContext?.slug && await matches(req, req.tenant)) return next();
    next(new ServiceError({ code: 'FORBIDDEN', statusCode: 403,
      message: 'Tenant origin required', publicMessage: 'Forbidden' }));
  }
  return { tenantCors, validateOrigin };
}

module.exports = { createTenantBrowser };
