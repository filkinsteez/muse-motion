// Line text is plain text. Numbered ("1. ", "2) ") and bulleted ("- ", "• ", "* ") lines become list
// items so list-like copy renders like the Figma <ol>; blank lines become one empty line of height.

export interface ListItem {
  marker: number;
  text: string;
}

export type BodyBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'blank' }
  | { kind: 'list'; ordered: boolean; items: ListItem[] };

const ORDERED_ITEM = /^\s*(\d{1,3})[.)]\s+(\S.*)$/;
const BULLET_ITEM = /^\s*[-•*]\s+(\S.*)$/;
const CONTINUATION = /^\s+\S/;

export function parseBody(text: string): BodyBlock[] {
  const blocks: BodyBlock[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const last = blocks[blocks.length - 1];
    if (line.trim() === '') {
      blocks.push({ kind: 'blank' });
      continue;
    }
    const ordered = ORDERED_ITEM.exec(line);
    const bullet = ordered ? null : BULLET_ITEM.exec(line);
    if (ordered || bullet) {
      const item: ListItem = ordered ? { marker: Number(ordered[1]), text: ordered[2] } : { marker: 0, text: bullet![1] };
      if (last?.kind === 'list' && last.ordered === Boolean(ordered)) last.items.push(item);
      else blocks.push({ kind: 'list', ordered: Boolean(ordered), items: [item] });
      continue;
    }
    if (last?.kind === 'list' && CONTINUATION.test(line)) {
      const item = last.items[last.items.length - 1];
      item.text = `${item.text}\n${line.trim()}`;
      continue;
    }
    blocks.push({ kind: 'paragraph', text: line });
  }
  let start = 0;
  let end = blocks.length;
  while (start < end && blocks[start].kind === 'blank') start++;
  while (end > start && blocks[end - 1].kind === 'blank') end--;
  return blocks.slice(start, end);
}
