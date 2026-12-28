'use strict';

// Express "trust proxy" setting parser.
//
// Deployment assumptions:
// - Default (false): the API receives connections directly from clients. The
//   socket address is the client IP and X-Forwarded-* headers are ignored.
// - Number N (1-10): exactly N trusted reverse proxies sit in front of the API.
//   The nearest proxy must append the client address to X-Forwarded-For and
//   must be the only path to the API port. Express then takes req.ip from the
//   rightmost untrusted hop, so extra, client-supplied X-Forwarded-For entries
//   on the left are ignored.
//   SECURITY REQUIREMENT: when N > 0, the API port must not be directly
//   reachable from untrusted networks. A direct client is counted as a trusted
//   hop and could set req.ip with a single X-Forwarded-For entry.
// - "true" and "*" are always rejected. They would trust every hop and let any
//   client choose its own req.ip with a forged X-Forwarded-For header.

const MAX_TRUST_PROXY_HOPS = 10;
const INVALID_MESSAGE = 'TRUST_PROXY must be "false" or an integer from 0 to 10.';

/**
 * @param {string|undefined|null} raw
 * @returns {{ ok: true, value: false|number } | { ok: false, error: string }}
 */
function parseTrustProxy(raw) {
  if (raw === undefined || raw === null) {
    return { ok: true, value: false };
  }

  if (typeof raw !== 'string') {
    return { ok: false, error: INVALID_MESSAGE };
  }

  const text = raw.trim();

  if (text === '') {
    return { ok: true, value: false };
  }

  if (text.toLowerCase() === 'false') {
    return { ok: true, value: false };
  }

  if (!/^\d{1,2}$/.test(text)) {
    return { ok: false, error: INVALID_MESSAGE };
  }

  const hops = Number(text);

  if (!Number.isInteger(hops) || hops < 0 || hops > MAX_TRUST_PROXY_HOPS) {
    return { ok: false, error: INVALID_MESSAGE };
  }

  return { ok: true, value: hops === 0 ? false : hops };
}

module.exports = { parseTrustProxy, MAX_TRUST_PROXY_HOPS };
