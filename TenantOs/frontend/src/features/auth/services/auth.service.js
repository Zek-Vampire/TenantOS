import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';

export const authService = {
  login: ({ email, password, tenantSlug }) =>
    api.post(endpoints.auth.login, { email, password }, { tenantSlug }),
  me: (tenantSlug) => api.get(endpoints.auth.me, { tenantSlug }),
  logout: (tenantSlug) => api.post(endpoints.auth.logout, undefined, { tenantSlug }),
};
