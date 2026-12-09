// Organizers type shift descriptions as one block of plain text. This breaks a long block into
// short paragraphs and turns web addresses into links so the signup page reads easily.

const SENTENCES_PER_PARAGRAPH = 3;
const URL_PATTERN = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)])/g;

// A sentence ends at . ! or ? followed by a space and a capital letter, so "i.e. flat" stays whole.
const splitSentences = (text) => text.split(/(?<=[.!?])\s+(?=[A-Z"“(])/);

/** Text and link pieces for one paragraph. A link's label is its site name, like usacycling.org. */
function linkPieces(text) {
  return text.split(URL_PATTERN).filter(Boolean).map((part) => {
    if (!/^https?:\/\//.test(part)) return { text: part };
    let label = part;
    try { label = new URL(part).hostname.replace(/^www\./, ''); } catch { /* keep the address */ }
    return { href: part, label };
  });
}

/** Paragraphs of pieces. Blank lines the organizer typed are kept; one long block is split by sentences. */
export function descriptionParagraphs(description = '') {
  const typed = String(description ?? '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const paragraphs = typed.length > 1 ? typed : typed.flatMap((block) => {
    const sentences = splitSentences(block);
    const groups = [];
    for (let i = 0; i < sentences.length; i += SENTENCES_PER_PARAGRAPH) {
      groups.push(sentences.slice(i, i + SENTENCES_PER_PARAGRAPH).join(' '));
    }
    return groups;
  });
  return paragraphs.map(linkPieces);
}

/** The opening sentences of a description, kept under about `max` characters, for a short summary. */
export function descriptionSummary(description = '', max = 180) {
  const text = String(description ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  let summary = '';
  for (const sentence of splitSentences(text)) {
    if (summary && summary.length + sentence.length + 1 > max) break;
    summary = summary ? `${summary} ${sentence}` : sentence;
  }
  return summary.length > max + 60 ? `${summary.slice(0, max).replace(/\s+\S*$/, '')}…` : summary;
}
