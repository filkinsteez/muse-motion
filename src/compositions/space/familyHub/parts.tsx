import type { CSSProperties, JSX } from 'react';
import { FOOTNOTE_BASELINE_SHIFT } from '../../thread/tokens';
import { ReadyImage } from '../../thread/ReadyImage';
import { C, DAY_CELL, DOTS, MUSE_PAIR, PERSON, T, FH_ASSETS } from './tokens';

export type AssetUrl = (path: string) => string;

// Chromium sets 13/18 Optimistic AI VF text ~1px higher than Figma (see thread/tokens).
export const footnoteShift: CSSProperties = { position: 'relative', top: FOOTNOTE_BASELINE_SHIFT };

export function Text(props: { style: CSSProperties; children: string; textStyle: CSSProperties }): JSX.Element {
  return <p style={{ margin: 0, whiteSpace: 'nowrap', ...props.style, ...props.textStyle }}>{props.children}</p>;
}

export function PersonAvatar(props: {
  initial: string;
  colors: { bg: string; text: string };
  size: 24 | 40;
  textStyle: CSSProperties;
  style?: CSSProperties;
}): JSX.Element {
  const big = props.size === PERSON.size40;
  return (
    <div
      style={{
        width: props.size,
        height: props.size,
        boxSizing: 'border-box',
        borderRadius: 9999,
        border: `${big ? 2 : 1.5}px solid ${C.white}`,
        background: props.colors.bg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...props.style,
      }}
    >
      <Text style={{ ...(big ? T.initial40 : T.initial24), color: props.colors.text, textAlign: 'center' }} textStyle={props.textStyle}>
        {props.initial}
      </Text>
    </div>
  );
}

// Muse avatars crop a 150% image box: inset 0 / -25.5% / -50% / -24.5% of the circle.
function MuseFace(props: { src: string; box: number }): JSX.Element {
  return (
    <ReadyImage
      src={props.src}
      style={{
        position: 'absolute',
        left: -0.245 * props.box,
        top: 0,
        width: props.box * 1.5,
        height: props.box * 1.5,
        maxWidth: 'none',
        objectFit: 'cover',
        display: 'block',
      }}
    />
  );
}

// Figma draws the second Muse's white ring over its image (strokes don't inset children), so the face is
// framed against the full circle and the ring is an overlay. `theirs` is the other person's Muse (default Fox).
export function MusePair(props: { assetUrl: AssetUrl; theirs?: string }): JSX.Element {
  const s = MUSE_PAIR.size;
  return (
    <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
      <div style={{ position: 'relative', width: s, height: s, borderRadius: 9999, overflow: 'hidden', marginRight: MUSE_PAIR.overlap, flexShrink: 0 }}>
        <MuseFace src={props.assetUrl(FH_ASSETS.museJollybot)} box={s} />
      </div>
      <div style={{ position: 'relative', width: s, height: s, borderRadius: 9999, overflow: 'hidden', flexShrink: 0 }}>
        <MuseFace src={props.assetUrl(props.theirs ?? FH_ASSETS.museFox)} box={s} />
        <div
          aria-hidden
          style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', borderRadius: 9999, border: `${MUSE_PAIR.border}px solid ${C.white}` }}
        />
      </div>
    </div>
  );
}

export function SectionHeader(props: { title: string; trailing?: string; textStyle: CSSProperties }): JSX.Element {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
      <Text style={{ ...T.body, color: C.textPrimary }} textStyle={props.textStyle}>
        {props.title}
      </Text>
      {props.trailing ? (
        <Text style={{ ...T.subhead, color: C.textSecondary }} textStyle={props.textStyle}>
          {props.trailing}
        </Text>
      ) : null}
    </div>
  );
}

export function Dots(props: { src: string; style?: CSSProperties }): JSX.Element {
  return (
    <div style={{ position: 'relative', width: DOTS.width, height: DOTS.height, flexShrink: 0, ...props.style }}>
      <ReadyImage src={props.src} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}

export function DayCell(props: {
  day: string;
  date: string;
  active: boolean;
  dots: JSX.Element;
  textStyle: CSSProperties;
}): JSX.Element {
  return (
    <div
      style={{
        width: DAY_CELL.width,
        boxSizing: 'border-box',
        padding: `${DAY_CELL.paddingY}px 0`,
        borderRadius: DAY_CELL.radius,
        background: props.active ? C.dayActive : undefined,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        flexShrink: 0,
      }}
    >
      <Text style={{ ...T.footnoteMedium, ...footnoteShift, color: props.active ? C.white : C.textSecondary }} textStyle={props.textStyle}>
        {props.day}
      </Text>
      <Text style={{ ...T.body, color: props.active ? C.white : C.textPrimary }} textStyle={props.textStyle}>
        {props.date}
      </Text>
      {props.dots}
    </div>
  );
}
