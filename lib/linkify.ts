export type TextPart = { text: string; url?: string; seconds?: number };

const FOUND = /(https?:\/\/[^\s<>"]+)|(?<![\d:.])(\d{1,2}(?::[0-5]\d){1,2})(?![\d:])/g;

/** Splits a description or comment into plain text, links, and times like 12:34 that fall inside a video this long. */
export function splitText(text: string, durationS: number): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(FOUND)) {
    const part = m[1] ? linkPart(m[1]) : timePart(m[2], durationS);
    if (!part) continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    parts.push(part);
    at = m.index + part.text.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** The punctuation that ends a sentence isn't part of the link before it. */
function linkPart(raw: string): TextPart {
  const url = raw.replace(raw.includes('(') ? /[.,;:!?'\]]+$/ : /[.,;:!?'\])]+$/, '');
  return { text: url, url };
}

function timePart(text: string, durationS: number): TextPart | null {
  const seconds = text.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
  return seconds < durationS ? { text, seconds } : null;
}
