import { deepEqual, equal } from 'node:assert/strict';
import { descriptionParagraphs } from '../../src/lib/descriptionText.js';

Deno.test('a long block splits into paragraphs of three sentences without breaking abbreviations', () => {
  const text = 'One (i.e. flat tire or worse). Two. Three. Four. Five.';
  const paragraphs = descriptionParagraphs(text).map((p) => p.map((piece) => piece.text).join(''));
  deepEqual(paragraphs, ['One (i.e. flat tire or worse). Two. Three.', 'Four. Five.']);
});

Deno.test('blank lines the organizer typed are kept as paragraphs', () => {
  equal(descriptionParagraphs('First part. More.\n\nSecond part.').length, 2);
});

Deno.test('web addresses become links labelled with the site name, leaving trailing punctuation outside', () => {
  deepEqual(descriptionParagraphs('See https://www.example.org/a/b.'), [[
    { text: 'See ' },
    { href: 'https://www.example.org/a/b', label: 'example.org' },
    { text: '.' },
  ]]);
});

Deno.test('an empty description has no paragraphs', () => {
  deepEqual(descriptionParagraphs(''), []);
  deepEqual(descriptionParagraphs(null), []);
});

Deno.test('a summary keeps whole opening sentences and shortens one long sentence', async () => {
  const { descriptionSummary } = await import('../../src/lib/descriptionText.js');
  equal(descriptionSummary('Drive the course. Pick up riders who need help. Bring water for yourself and a friend.', 50),
    'Drive the course. Pick up riders who need help.');
  const long = descriptionSummary(`${'word '.repeat(80)}end.`, 40);
  equal(long.endsWith('…'), true);
  equal(long.length <= 41, true);
  equal(descriptionSummary(''), '');
});
