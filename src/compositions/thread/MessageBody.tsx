import { useMemo, type CSSProperties, type JSX } from 'react';
import type { Locale } from '../../engine/schema';
import { localeTextStyle } from '../../styles/text';
import { parseBody, type BodyBlock } from './richText';
import { BODY_LINE_HEIGHT, COLORS, LIST_ITEM, TYPE } from './tokens';

function renderBlock(block: BodyBlock, key: number, textStyle: CSSProperties): JSX.Element {
  switch (block.kind) {
    case 'paragraph':
      return (
        <p key={key} style={{ margin: 0, whiteSpace: 'pre-wrap', ...textStyle }}>
          {block.text}
        </p>
      );
    case 'blank':
      return <div key={key} aria-hidden style={{ height: BODY_LINE_HEIGHT }} />;
    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul';
      return (
        <ListTag key={key} style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {block.items.map((item, i) => (
            <li
              key={i}
              value={block.ordered ? item.marker : undefined}
              style={{
                position: 'relative',
                marginInlineStart: LIST_ITEM.indent,
                marginBottom: i < block.items.length - 1 ? LIST_ITEM.gap : 0,
                whiteSpace: 'pre-wrap',
                ...textStyle,
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  insetInlineEnd: '100%',
                  marginInlineEnd: LIST_ITEM.markerGap,
                  whiteSpace: 'nowrap',
                }}
              >
                {block.ordered ? `${item.marker}.` : '•'}
              </span>
              {item.text}
            </li>
          ))}
        </ListTag>
      );
    }
    default: {
      const unhandled: never = block;
      throw new Error(`Unhandled body block ${JSON.stringify(unhandled)}`);
    }
  }
}

export function MessageBody(props: { text: string; locale: Locale; style?: CSSProperties }): JSX.Element {
  const blocks = useMemo(() => parseBody(props.text), [props.text]);
  const textStyle = localeTextStyle(props.locale);
  return (
    <div data-thread-body="" style={{ ...TYPE.body, color: COLORS.textPrimary, width: '100%', ...props.style }}>
      {blocks.map((block, i) => renderBlock(block, i, textStyle))}
    </div>
  );
}
