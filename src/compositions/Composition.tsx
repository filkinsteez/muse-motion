import type { CSSProperties } from 'react';
import { useFrameContext } from '../engine/FrameContext';
import { FONT_STACK, langAttr } from '../styles/text';
import { Sequence } from './Sequence';

/** Host pages scope their CSS to stop at this class: `@scope (.editor-ui) to (.muse-composition)`. */
export const COMPOSITION_CLASS = 'muse-composition';

/**
 * Inherited properties pinned to what they compute to on render.html, which styles nothing above the composition,
 * so a host page's typography (the editor UI) can't reach the preview. Covers everything Tailwind utilities and
 * preflight, the shadcn base styles, and common resets can set; canvastext is #000 in the light scheme and
 * `medium` is 16px. Visibility and properties that don't change the picture (cursor, pointer-events, user-select,
 * tap highlight) stay with the host.
 */
const RENDER_PAGE_INHERITED: CSSProperties = {
  color: '#000',
  colorScheme: 'light',
  direction: 'ltr',
  writingMode: 'horizontal-tb',
  fontSize: 16,
  lineHeight: 'normal',
  fontWeight: 400,
  fontStyle: 'normal',
  fontStretch: 'normal',
  fontVariant: 'normal',
  fontFeatureSettings: 'normal',
  fontVariationSettings: 'normal',
  WebkitFontSmoothing: 'auto',
  MozOsxFontSmoothing: 'auto',
  textRendering: 'auto',
  textSizeAdjust: 'auto',
  letterSpacing: 'normal',
  wordSpacing: 'normal',
  textAlign: 'start',
  textIndent: 0,
  textTransform: 'none',
  textShadow: 'none',
  textUnderlineOffset: 'auto',
  WebkitTextFillColor: 'currentcolor',
  whiteSpace: 'normal',
  textWrap: 'wrap',
  wordBreak: 'normal',
  overflowWrap: 'normal',
  hyphens: 'manual',
  tabSize: 8,
  listStyle: 'outside none disc',
  borderCollapse: 'separate',
  borderSpacing: 0,
  captionSide: 'top',
  fill: '#000',
  stroke: 'none',
  strokeWidth: 1,
};

export function Composition(): JSX.Element {
  const { format, locale } = useFrameContext();
  return (
    <div
      className={COMPOSITION_CLASS}
      data-muse-composition={format.id}
      lang={langAttr(locale)}
      style={{
        ...RENDER_PAGE_INHERITED,
        position: 'relative',
        width: format.width,
        height: format.height,
        overflow: 'hidden',
        background: 'transparent',
        fontFamily: FONT_STACK,
      }}
    >
      <Sequence />
    </div>
  );
}
