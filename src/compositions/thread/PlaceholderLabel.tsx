import type { JSX } from 'react';
import { COLORS, TYPE } from './tokens';

// Bottom-centred: the top strip of the screen sits behind the device's dynamic island.
export function PlaceholderLabel(props: { text: string }): JSX.Element {
  return (
    <div
      data-thread-placeholder=""
      style={{
        position: 'absolute',
        left: 24,
        right: 24,
        bottom: 34,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        lang="en"
        style={{
          padding: '4px 10px',
          borderRadius: 9999,
          background: COLORS.placeholderFill,
          color: COLORS.placeholderText,
          ...TYPE.placeholder,
          letterSpacing: 0.2,
          textAlign: 'center',
        }}
      >
        {props.text}
      </div>
    </div>
  );
}
