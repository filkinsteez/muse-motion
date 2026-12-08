import type { JSX } from 'react';
import { ReadyImage } from '../ReadyImage';
import { COLORS, KEYBOARD, MUSE_CHAT_ASSETS, SCREEN } from './tokens';

interface KeyBox {
  x: number;
  y: number;
  width: number;
}

// Key boxes in keyboard coordinates, read off the Figma export (rows of equal keys, 6px gaps, 43px tall).
const KEY_HEIGHT = 43;
const KEY_RADIUS = 8.5;
const ROWS: { keys: string; x: number; y: number; width: number }[] = [
  { keys: 'qwertyuiop', x: 6.67, y: 52, width: 32.566 },
  { keys: 'asdfghjkl', x: 26.67, y: 106, width: 32.4066 },
  { keys: 'zxcvbnm', x: 65.92, y: 160, width: 32.1657 },
];
const SPACE: KeyBox = { x: 104.67, y: 216, width: 183.66 };

export function keyBox(grapheme: string): KeyBox | null {
  if (/^\s$/u.test(grapheme)) return SPACE;
  const key = grapheme.toLowerCase();
  for (const row of ROWS) {
    const i = row.keys.indexOf(key);
    if (key.length === 1 && i >= 0) return { x: row.x + i * (row.width + 6), y: row.y, width: row.width };
  }
  return null;
}

// The iOS keyboard from Figma 56:927 as one vector asset; the newest typed key lights up briefly.
export function Keyboard(props: {
  top: number;
  press: { grapheme: string; strength: number } | null;
  assetUrl: (path: string) => string;
}): JSX.Element {
  const box = props.press ? keyBox(props.press.grapheme) : null;
  return (
    <div
      data-musechat-keyboard=""
      style={{
        position: 'absolute',
        left: 0,
        top: props.top,
        width: SCREEN.width,
        height: KEYBOARD.height,
        visibility: props.top >= SCREEN.height ? 'hidden' : undefined,
      }}
    >
      <ReadyImage
        src={props.assetUrl(MUSE_CHAT_ASSETS.keyboard)}
        style={{ display: 'block', width: SCREEN.width, height: KEYBOARD.height }}
      />
      {box && props.press ? (
        <div
          aria-hidden
          style={{
            position: 'absolute',
            left: box.x,
            top: box.y,
            width: box.width,
            height: KEY_HEIGHT,
            borderRadius: KEY_RADIUS,
            background: COLORS.keyPress,
            opacity: props.press.strength,
          }}
        />
      ) : null}
    </div>
  );
}
