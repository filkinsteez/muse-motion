import type { CSSProperties, ReactNode } from 'react';
import type { PlaceholderDeviceLayout, RoundedRect } from './geometry';
import type { Rect } from '../../engine/schema';

const TITANIUM = 'linear-gradient(160deg, #707175 0%, #47484c 18%, #393a3d 46%, #404145 72%, #5e5f63 100%)';
const BUTTON_LEFT = 'linear-gradient(90deg, #2a2b2e 0%, #56575b 55%, #3d3e41 100%)';
const BUTTON_RIGHT = 'linear-gradient(270deg, #2a2b2e 0%, #56575b 55%, #3d3e41 100%)';
const GLASS = '#050506';

function box(rect: Rect, radius?: number): CSSProperties {
  return { position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height, borderRadius: radius };
}

function rounded(rect: RoundedRect): CSSProperties {
  return box(rect, rect.radius);
}

/** CSS stand-in for the photographed device: titanium band, black glass border, Dynamic Island. */
export function PlaceholderDevice({ layout, children }: { layout: PlaceholderDeviceLayout; children: ReactNode }) {
  const { body, glass, screen, island, buttons, scale } = layout;
  const h = body.height;
  const hairline = Math.max(1, 0.6 * scale);

  return (
    <>
      <div
        style={{
          ...rounded(body),
          boxShadow: `0 ${0.02 * h}px ${0.05 * h}px rgba(0, 0, 0, 0.16), 0 ${0.005 * h}px ${0.012 * h}px rgba(0, 0, 0, 0.12)`,
        }}
      />
      {buttons.map((button, i) => (
        <div
          key={i}
          style={{
            ...box(button, button.width / 2),
            background: button.side === 'left' ? BUTTON_LEFT : BUTTON_RIGHT,
          }}
        />
      ))}
      <div
        style={{
          ...rounded(body),
          background: TITANIUM,
          boxShadow: `inset 0 0 0 ${hairline}px rgba(255, 255, 255, 0.2), inset 0 0 0 ${2.5 * hairline}px rgba(0, 0, 0, 0.22)`,
        }}
      />
      <div
        style={{
          ...rounded(glass),
          background: GLASS,
          boxShadow: `0 0 0 ${hairline}px rgba(0, 0, 0, 0.6), inset 0 0 0 ${hairline}px rgba(255, 255, 255, 0.08)`,
        }}
      />
      <div style={{ ...rounded(screen), overflow: 'hidden', background: '#000' }}>{children}</div>
      <div style={{ ...rounded(island), background: '#000' }} />
    </>
  );
}
