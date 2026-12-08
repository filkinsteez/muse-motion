import { Fragment, useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react';
import { flushSync } from 'react-dom';
import { continueRender, delayRender } from '../../../engine/readiness';
import type { Locale } from '../../../engine/schema';
import { localeTextStyle } from '../../../styles/text';
import { Icon } from './Chrome';
import { COLORS, COMPOSER, CURSOR, LINE_HEIGHT, MUSE_CHAT_ASSETS, RING, SCREEN, TYPE } from './tokens';

const caretStyle: CSSProperties = {
  width: CURSOR.width,
  height: CURSOR.height,
  borderRadius: CURSOR.radius,
  background: COLORS.cursor,
};

const button: CSSProperties = {
  width: COMPOSER.button,
  height: COMPOSER.button,
  boxSizing: 'border-box',
  padding: COMPOSER.buttonPadding,
  flexShrink: 0,
  borderRadius: 9999,
};

const textInset = (COMPOSER.button - LINE_HEIGHT) / 2;
const caretTop = (LINE_HEIGHT - CURSOR.height) / 2;

/** Splits `text` at pre-measured soft line-break UTF-16 indices so partial words never flash on line N before wrapping to N+1. */
export function splitAtWrapBreaks(text: string, breaks: readonly number[]): string[] {
  if (!text || breaks.length === 0) return [text];
  const lines: string[] = [];
  let start = 0;
  for (const br of breaks) {
    if (br <= start) continue;
    if (br >= text.length) break;
    lines.push(text.slice(start, br));
    start = br;
  }
  lines.push(text.slice(start));
  return lines;
}

/**
 * Measures UTF-16 indices where `fullText` naturally soft-wraps inside `el`. Uses geometric comparison against
 * each line's own start so it remains accurate even inside Phone3D's tilted perspective `matrix3d` transform.
 */
function measureWrapBreaks(el: HTMLElement, text: string, locale: Locale): number[] | null {
  const node = el.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE || !text) return null;
  if (typeof document === 'undefined' || typeof document.createRange !== 'function') return null;
  const range = document.createRange();
  if (typeof range.getClientRects !== 'function') return null;
  const segs: { segment: string; index: number }[] =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? Array.from(new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(text))
      : Array.from(text).map((segment, index) => ({ segment, index }));

  const breaks: number[] = [];
  let prevLeft = -Infinity;
  let lineStartTop = -Infinity;
  let lineHeight = 0;
  let sawLineContent = false;
  let sawAnyRect = false;

  for (const seg of segs) {
    if (seg.segment === '\n') {
      sawLineContent = false;
      prevLeft = -Infinity;
      lineStartTop = -Infinity;
      continue;
    }
    if (/^\s+$/u.test(seg.segment)) continue;
    range.setStart(node, seg.index);
    range.setEnd(node, seg.index + seg.segment.length);
    const rect = range.getClientRects()[0];
    if (!rect || (rect.width === 0 && rect.height === 0)) continue;
    sawAnyRect = true;
    if (!sawLineContent) {
      sawLineContent = true;
      prevLeft = rect.left;
      lineStartTop = rect.top;
      lineHeight = rect.height;
      continue;
    }
    if (rect.left < prevLeft - 2 && rect.top > lineStartTop + lineHeight * 0.45) {
      breaks.push(seg.index);
      lineStartTop = rect.top;
      lineHeight = rect.height;
    }
    prevLeft = rect.left;
  }
  return sawAnyRect ? breaks : null;
}

function sameBreaks(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Figma "Composer": `bottom` is the bottom edge of the block including its 10px margins. The field grows upward
// with the typed text (up to COMPOSER.maxLines, newest lines kept in view) and its buttons stay on the last line.
export function Composer(props: {
  bottom: number;
  text: string;
  fullText?: string;
  holdsReadiness?: boolean;
  caretOpacity: number;
  placeholder: string;
  locale: Locale;
  assetUrl: (path: string) => string;
}): JSX.Element {
  const { text, fullText, holdsReadiness = false, caretOpacity, locale, assetUrl } = props;
  const measureRef = useRef<HTMLParagraphElement>(null);
  const [wrapBreaks, setWrapBreaks] = useState<number[] | null>(null);

  const measure = useCallback(() => {
    const el = measureRef.current;
    if (!el || !fullText) {
      setWrapBreaks((prev) => (prev === null ? prev : null));
      return;
    }
    const next = measureWrapBreaks(el, fullText, locale);
    setWrapBreaks((prev) => (sameBreaks(prev, next) ? prev : next));
  }, [fullText, locale]);

  useLayoutEffect(measure, [measure]);

  useLayoutEffect(() => {
    if (!holdsReadiness || !fullText) return;
    const handle = delayRender('composer wrap layout');
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      continueRender(handle);
    };
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    (fonts ? fonts.ready : Promise.resolve()).then(() => {
      if (released) return;
      flushSync(measure);
      release();
    }, release);
    return release;
  }, [holdsReadiness, fullText, measure]);

  const inputStyle: CSSProperties = {
    margin: 0,
    ...TYPE.body,
    color: text ? COLORS.textPrimary : COLORS.textSecondary,
    whiteSpace: 'pre-wrap',
    ...localeTextStyle(locale),
  };

  const lines = text ? splitAtWrapBreaks(text, wrapBreaks ?? []) : [];

  return (
    <div
      data-musechat-composer=""
      style={{
        position: 'absolute',
        left: COMPOSER.marginX,
        bottom: SCREEN.height - props.bottom + COMPOSER.marginY,
        width: SCREEN.width - COMPOSER.marginX * 2,
        minHeight: COMPOSER.height,
        boxSizing: 'border-box',
        padding: COMPOSER.padding,
        borderRadius: COMPOSER.radius,
        background: COLORS.surface,
        boxShadow: RING,
        display: 'flex',
        alignItems: 'flex-end',
        gap: COMPOSER.gap,
        overflow: 'hidden',
      }}
    >
      <div style={button}>
        <Icon src={assetUrl(MUSE_CHAT_ASSETS.plus)} size={COMPOSER.iconSize} />
      </div>
      <div
        style={{
          position: 'relative',
          flex: '1 0 0',
          minWidth: 1,
          boxSizing: 'border-box',
          padding: `${textInset}px 0`,
          maxHeight: LINE_HEIGHT * COMPOSER.maxLines + textInset * 2,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
        }}
      >
        {fullText ? (
          <p
            ref={measureRef}
            aria-hidden
            style={{
              ...inputStyle,
              position: 'absolute',
              left: 0,
              right: 0,
              top: textInset,
              visibility: 'hidden',
              pointerEvents: 'none',
            }}
          >
            {fullText}
          </p>
        ) : null}
        <p data-musechat-input="" style={inputStyle}>
          {text ? (
            lines.map((line, i) => {
              const isLast = i === lines.length - 1;
              return (
                <Fragment key={i}>
                  {i > 0 ? <br /> : null}
                  {isLast ? (
                    <span style={wrapBreaks !== null ? { whiteSpace: 'pre' } : undefined}>
                      {line}
                      <span
                        style={{
                          position: 'relative',
                          display: 'inline-block',
                          width: 0,
                          height: LINE_HEIGHT,
                          verticalAlign: 'top',
                        }}
                      >
                        <span
                          data-musechat-caret=""
                          style={{
                            ...caretStyle,
                            position: 'absolute',
                            left: CURSOR.gap,
                            top: caretTop,
                            opacity: caretOpacity,
                          }}
                        />
                      </span>
                    </span>
                  ) : (
                    line
                  )}
                </Fragment>
              );
            })
          ) : (
            props.placeholder
          )}
        </p>
        {!text && caretOpacity > 0 ? (
          <span
            data-musechat-caret=""
            style={{ ...caretStyle, position: 'absolute', left: 0, top: textInset + caretTop, opacity: caretOpacity }}
          />
        ) : null}
      </div>
      {/* Both stay mounted so neither icon loads mid-animation. */}
      <div data-musechat-send="" style={{ ...button, background: COLORS.sendFill, display: text ? 'block' : 'none' }}>
        <Icon src={assetUrl(MUSE_CHAT_ASSETS.arrowUp)} size={COMPOSER.iconSize} />
      </div>
      <div data-musechat-mic="" style={{ ...button, display: text ? 'none' : 'block' }}>
        <Icon src={assetUrl(MUSE_CHAT_ASSETS.microphone)} size={COMPOSER.iconSize} />
      </div>
    </div>
  );
}
