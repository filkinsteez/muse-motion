import type { Participant } from '../../engine/schema';

export interface ParsedRow {
  /** 1-based source line */
  lineNo: number;
  /** the name as written, when the line had a speaker tag */
  name: string | null;
  /** matched participant id (null → needs mapping) */
  speaker: string | null;
  text: string;
}

export interface ParsedScript {
  rows: ParsedRow[];
  /** tags that didn't match any participant (normalized display form) */
  unknownNames: string[];
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

export function normalizeName(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[*_`"“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Strip one layer of wrapping quotes from a line of dialogue. */
function unquote(s: string): string {
  const t = s.trim();
  const pairs: [string, string][] = [
    ['"', '"'],
    ['“', '”'],
    ['「', '」'],
    ['『', '』'],
  ];
  for (const [a, b] of pairs) if (t.length >= 2 && t.startsWith(a) && t.endsWith(b)) return t.slice(a.length, -b.length).trim();
  return t;
}

/**
 * Resolve a speaker tag. Exact matches on displayName, ownerLabel, or id win;
 * single letters A/B/C… map to participants by order.
 */
export function matchSpeaker(tag: string, speakers: Participant[]): string | null {
  const n = normalizeName(tag);
  if (!n) return null;
  for (const p of speakers) {
    if ([p.displayName, p.ownerLabel, p.id].some((v) => v && normalizeName(v) === n)) return p.id;
  }
  if (n.length === 1) {
    const i = LETTERS.indexOf(n);
    if (i >= 0 && i < speakers.length) return speakers[i].id;
  }
  return null;
}

// "Name: text", "- A: text", "1. You: text", "**Nomos**: text", full-width colon for CJK scripts
const TAGGED = /^\s*(?:[-*•]\s+|\d+[.)]\s+)?(?:\*\*)?([^:：]{1,40}?)(?:\*\*)?\s*[:：]\s*(.*)$/;

function looksLikeName(tag: string): boolean {
  const t = tag.trim();
  return t.length > 0 && t.length <= 32 && !/\d/.test(t) && t.split(/\s+/).length <= 4 && !/[?!.,]$/.test(t);
}

/**
 * Parse a pasted script into dialogue rows.
 * - `Name: text` starts a row; Name matches displayName, ownerLabel, id, or A/B/C by order.
 * - Lines without a tag continue the previous row (joined with a newline).
 * - If no line has a tag at all, each line becomes a row and the first `alternate` speakers take turns.
 */
export function parseScript(input: string, speakers: Participant[], alternate = speakers.length): ParsedScript {
  const turnTakers = speakers.slice(0, Math.max(1, alternate));
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const tagged = lines.map((raw) => {
    const m = TAGGED.exec(raw);
    if (!m) return null;
    const tag = m[1].trim();
    const speaker = matchSpeaker(tag, speakers);
    if (speaker) return { tag, speaker, text: m[2] };
    if (looksLikeName(tag)) return { tag, speaker: null, text: m[2] };
    return null;
  });

  const rows: ParsedRow[] = [];
  const unknown = new Set<string>();
  const anyTagged = tagged.some(Boolean);

  lines.forEach((raw, i) => {
    const t = tagged[i];
    if (t) {
      if (!t.speaker) unknown.add(t.tag);
      rows.push({ lineNo: i + 1, name: t.tag, speaker: t.speaker, text: unquote(t.text) });
      return;
    }
    const text = raw.trim();
    if (!text) return;
    if (!anyTagged) {
      const sp = turnTakers.length ? turnTakers[rows.length % turnTakers.length].id : null;
      rows.push({ lineNo: i + 1, name: null, speaker: sp, text: unquote(text) });
      return;
    }
    const prev = rows[rows.length - 1];
    if (prev) prev.text = prev.text ? `${prev.text}\n${unquote(text)}` : unquote(text);
    else rows.push({ lineNo: i + 1, name: null, speaker: null, text: unquote(text) });
  });

  return { rows, unknownNames: [...unknown] };
}
