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
