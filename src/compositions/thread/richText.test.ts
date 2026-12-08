import { describe, expect, it } from 'vitest';
import { FIGMA_DEV_LINES } from './dev/figmaConversation';
import { parseBody } from './richText';

describe('parseBody', () => {
  it('reproduces the Figma first-message structure: paragraph, blank, 2-item list, blank, paragraph', () => {
    const blocks = parseBody(FIGMA_DEV_LINES[0].text);
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'blank', 'list', 'blank', 'paragraph']);
    const list = blocks[2];
    expect(list.kind === 'list' && list.ordered).toBe(true);
    expect(list.kind === 'list' && list.items.map((i) => i.marker)).toEqual([1, 2]);
    expect(list.kind === 'list' && list.items[0].text.startsWith('Sensei, Dec 4–7')).toBe(true);
  });

  it('keeps plain sentences with numbers as paragraphs', () => {
    expect(parseBody('Can Dan cover Thursday’s 1:30 pickup?')).toEqual([
      { kind: 'paragraph', text: 'Can Dan cover Thursday’s 1:30 pickup?' },
    ]);
    expect(parseBody('2026 was busy.')[0].kind).toBe('paragraph');
  });

  it('groups bullets, keeps explicit numbering, and folds indented continuation lines', () => {
    expect(parseBody('- one\n• two\n\n3) three\n   more')).toEqual([
      { kind: 'list', ordered: false, items: [{ marker: 0, text: 'one' }, { marker: 0, text: 'two' }] },
      { kind: 'blank' },
      { kind: 'list', ordered: true, items: [{ marker: 3, text: 'three\nmore' }] },
    ]);
  });

  it('trims leading and trailing blank lines and CRLF', () => {
    expect(parseBody('\r\n\r\nHi\r\n\r\n')).toEqual([{ kind: 'paragraph', text: 'Hi' }]);
  });
});
