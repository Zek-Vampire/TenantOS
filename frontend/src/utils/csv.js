/** Browser-local CSV helpers. No server export endpoint is called. */

const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Escape one CSV cell. Text that starts with a spreadsheet formula character
 * is prefixed with a single quote so spreadsheet apps treat it as text.
 * Numeric values stay numeric.
 */
export function csvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Build CSV text from row objects and a column list [{ key, label }]. */
export function toCsv(rows, columns) {
  const header = columns.map((column) => csvCell(column.label)).join(',');
  const body = (Array.isArray(rows) ? rows : []).map((row) =>
    columns.map((column) => csvCell(row?.[column.key])).join(',')
  );
  return [header, ...body].join('\r\n') + '\r\n';
}

/** Keep a safe download name: no path separators, control characters or spaces. */
export function sanitizeFilename(name, fallback = 'tenantos-report') {
  const cleaned = String(name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

/**
 * Trigger a browser download for CSV text and revoke the object URL afterwards.
 * Returns { ok, error } so the caller can show a clear failure message.
 */
export function downloadCsv(filename, csv, options = {}) {
  const { documentRef = globalThis.document, urlRef = globalThis.URL, blobRef = globalThis.Blob } = options;
  if (!documentRef || !urlRef || typeof urlRef.createObjectURL !== 'function' || !blobRef) {
    return { ok: false, error: 'This browser cannot create a local file download.' };
  }
  let url;
  try {
    const blob = new blobRef([csv], { type: 'text/csv;charset=utf-8' });
    url = urlRef.createObjectURL(blob);
    const link = documentRef.createElement('a');
    link.href = url;
    link.download = sanitizeFilename(filename);
    link.rel = 'noopener';
    link.style.display = 'none';
    documentRef.body.appendChild(link);
    link.click();
    link.remove();
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error: error?.message || 'The local export could not be created.' };
  } finally {
    if (url) {
      try {
        urlRef.revokeObjectURL(url);
      } catch {
        /* revocation is best effort */
      }
    }
  }
}
