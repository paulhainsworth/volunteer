/**
 * One quoted CSV cell. Quotes are doubled, and text a spreadsheet would run as a formula starts with
 * an apostrophe. People type their own names, so an export can't trust them. The apostrophe also keeps
 * a phone number such as +1-510-555-0100 from being worked out as a sum.
 */
export function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^(\s*[=+\-@]|[\t\r\n])/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** A CSV file from a row of fixed column names and the rows below it. */
export const toCsv = (header, rows) => [header.join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\n');
