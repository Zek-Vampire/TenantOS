import { apiError } from './apiError.js';

const tenantHeaders = new Map();

export const apiClient = {
  baseURL: '',

  async request(path, options = {}) {
    const { method = 'GET', body, headers = {}, tenantSlug, mockOnly = false } = options;
    const url = `${this.baseURL}${path}`;
    const requestHeaders = { 'Content-Type': 'application/json', ...headers };
    const token = tokenStore.get(tenantSlug);
    if (token) requestHeaders['Authorization'] = `Bearer ${token}`;

    try {
      const response = await fetch(url, {
        method,
        headers: requestHeaders,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

      if (response.status === 401) throw apiError('Authentication required', 401, 'UNAUTHORIZED');
      if (response.status === 403) throw apiError('Forbidden', 403, 'PERMISSION_DENIED');
      if (response.status === 404) throw apiError('Not found', 404, 'NOT_FOUND');
      if (response.status === 409) throw apiError('Conflict', 409, 'CONFLICT');
      if (!response.ok) throw apiError(`Request failed: ${response.status}`, response.status, 'REQUEST_FAILED');

      const data = await response.json();
      return data;
    } catch (err) {
      if (err.name === 'TypeError' && err.message.includes('fetch')) {
        throw apiError('Network error', 0, 'NETWORK_ERROR');
      }
      throw err;
    }
  },

  get(path, options = {}) {
    return this.request(path, { ...options, method: 'GET' });
  },
  post(path, body, options = {}) {
    return this.request(path, { ...options, method: 'POST', body });
  },
  patch(path, body, options = {}) {
    return this.request(path, { ...options, method: 'PATCH', body });
  },
  delete(path, options = {}) {
    return this.request(path, { ...options, method: 'DELETE' });
  },
};

export const api = apiClient;