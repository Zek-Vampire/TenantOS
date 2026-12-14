'use strict';

// Log redaction.
//
// Error text can carry credentials and internal locations: database connection
// strings, user:password pairs in a URL, bearer tokens, API keys and absolute
// filesystem paths. This module is the single implementation used by both the
// HTTP error handler and the server lifecycle, so a secret cannot reach a log
// through either path.
//
// It only rewrites log text. Responses and error objects are never changed.

const REDACTED_MONGODB_URI = '[redacted-mongodb-uri]';
const REDACTED_CREDENTIALS = '[redacted-credentials]';
const REDACTED_VALUE = '[redacted]';
const REDACTED_PATH = '[redacted-path]';

// mongodb:// and mongodb+srv:// connection strings, with or without credentials.
const MONGODB_URI = /mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi;

// user:password@ inside any other URI scheme, for example redis:// or https://.
const URI_USERINFO = /([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi;

// Bearer and Basic credentials.
const AUTH_SCHEME = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{4,}/gi;

// Assignments such as password=..., token: ..., api_key=... and client_secret=...
// The negative lookahead keeps "Authorization: Bearer <token>" for the auth rule above.
const SECRET_ASSIGNMENT =
  /\b(password|passwd|pwd|secret|token|authorization|apikey|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)\b(["']?\s*[=:]\s*["']?)(?!(?:Bearer|Basic)\b)([^\s"'&,;]+)/gi;

// Absolute filesystem paths: Windows drive paths, UNC shares and common Unix
// roots. Ordinary request paths such as /api/v1/tenant are left alone.
const WINDOWS_PATH = /[A-Za-z]:\\[^\r\n]+/g;
const UNC_PATH = /\\\\[^\s"']+/g;
const POSIX_PATH =
  /(?<![\w.])\/(?:home|Users|root|opt|srv|etc|usr|var|private|mnt|Volumes|app|data)\/[^\s"',)]*/g;

/**
 * Turns any value into text without throwing. Error messages are normally
 * strings, but a malformed throw can carry another type.
 *
 * @param {unknown} value
 * @returns {string}
 */
function toText(value) {
  if (typeof value === 'string') {
    return value;
  }

  try {
    return String(value);
  } catch {
    return '[unprintable value]';
  }
}

/**
 * Removes secrets and internal locations from text that is about to be logged.
 *
 * @param {unknown} value
 * @returns {string} the same text with sensitive parts replaced by placeholders
 */
function redact(value) {
  let text = toText(value);

  // Order matters: a full connection string is replaced before the smaller
  // credential and path rules run over it.
  text = text.replace(MONGODB_URI, REDACTED_MONGODB_URI);
  text = text.replace(URI_USERINFO, `$1${REDACTED_CREDENTIALS}@`);
  text = text.replace(AUTH_SCHEME, (match, scheme) => `${scheme} ${REDACTED_VALUE}`);
  text = text.replace(
    SECRET_ASSIGNMENT,
    (match, name, separator) => `${name}${separator}${REDACTED_VALUE}`
  );
  text = text.replace(WINDOWS_PATH, REDACTED_PATH);
  text = text.replace(UNC_PATH, REDACTED_PATH);
  text = text.replace(POSIX_PATH, REDACTED_PATH);

  return text;
}

module.exports = {
  redact,
  REDACTED_MONGODB_URI,
  REDACTED_CREDENTIALS,
  REDACTED_VALUE,
  REDACTED_PATH,
};
