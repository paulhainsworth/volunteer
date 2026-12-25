import { equal } from 'node:assert/strict';
import { csvCell, toCsv } from '../../src/lib/utils/csvExport.js';

Deno.test('text a spreadsheet would run as a formula is kept as text', () => {
  equal(csvCell('=HYPERLINK("https://example.invalid","Open")'), `"'=HYPERLINK(""https://example.invalid"",""Open"")"`);
  for (const text of ['+1-510-555-0100', '-2+3', '@SUM(A1)', ' =1+1', '\t=1+1', '\r=1+1', '\n=1+1']) {
    equal(csvCell(text), `"'${text}"`);
  }
});

Deno.test('ordinary values are only quoted', () => {
  equal(csvCell('Ann "Ace" Able-Smith'), '"Ann ""Ace"" Able-Smith"');
  equal(csvCell('510-555-0100'), '"510-555-0100"');
  equal(csvCell('ann+race@example.invalid'), '"ann+race@example.invalid"');
  equal(csvCell(0), '"0"');
  equal(csvCell(null), '""');
  equal(csvCell(undefined), '""');
});

Deno.test('a file has its column names first and one line per row', () => {
  equal(toCsv(['Name', 'Hours'], [['=A1', 2], ['Bo, Jr.', 0]]), `Name,Hours\n"'=A1","2"\n"Bo, Jr.","0"`);
});
