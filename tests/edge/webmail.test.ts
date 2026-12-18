import { deepEqual, equal } from 'node:assert/strict';
import { webmailFor } from '../../src/lib/webmail.js';

Deno.test('free email domains open their own inbox', () => {
  equal(webmailFor('someone@gmail.com')?.name, 'Gmail');
  equal(webmailFor(' Someone@HOTMAIL.com ')?.name, 'Outlook');
  equal(webmailFor('a@yahoo.com')?.url, 'https://mail.yahoo.com/');
  equal(webmailFor('a@icloud.com')?.name, 'iCloud Mail');
});

Deno.test('other domains and bad input get no inbox link', () => {
  equal(webmailFor('coach@berkeleybikeclub.org'), null);
  equal(webmailFor('not-an-email'), null);
  equal(webmailFor(''), null);
  deepEqual(webmailFor(undefined), null);
});
