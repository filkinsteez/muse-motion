import { Fragment, useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { continueRender, delayRender } from '../../../engine/readiness';
import type { Locale } from '../../../engine/schema';
import { langAttr, localeTextStyle } from '../../../styles/text';
import { Icon } from './Chrome';
import { splitAtWrapBreaks, visualLineCount } from './timeline';
import { COLORS, COMPOSER, CURSOR, LINE_HEIGHT, MUSE_CHAT_ASSETS, RING, SCREEN, TYPE } from './tokens';

export { splitAtWrapBreaks, visualLineCount };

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

function measureBreaksOnElement(target: HTMLElement, text: string, locale: Locale): number[] | null {
  const node = target.firstChild;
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

/**
 * Measures UTF-16 indices where `fullText` naturally soft-wraps inside `el`.
 * When layout width is available (`el.offsetWidth > 0`), measures via a transient `scale = 1`
 * probe on `document.body` outside Phone3D's perspective `matrix3d` transform so every frame
 * and parallel render worker gets bit-identical wrap breaks regardless of 3D pose.
 */
function measureWrapBreaks(el: HTMLElement, text: string, locale: Locale): number[] | null {
  if (!text) return null;
  const width = el.offsetWidth;
  if (width > 0 && typeof document !== 'undefined' && document.body && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el);
    const probe = document.createElement('p');
    probe.lang = langAttr(locale);
    probe.setAttribute('aria-hidden', 'true');
    Object.assign(probe.style, {
      position: 'fixed',
      left: '-99999px',
      top: '0',
      width: `${width}px`,
      margin: '0',
      padding: '0',
      boxSizing: 'border-box',
      visibility: 'hidden',
      pointerEvents: 'none',
      fontFamily: computed.fontFamily,
      fontSize: computed.fontSize,
      lineHeight: computed.lineHeight,
      fontWeight: computed.fontWeight,
      fontVariationSettings: computed.fontVariationSettings,
      fontFeatureSettings: computed.fontFeatureSettings,
      fontKerning: computed.fontKerning,
      letterSpacing: computed.letterSpacing,
      wordSpacing: computed.wordSpacing,
      whiteSpace: computed.whiteSpace,
      overflowWrap: computed.overflowWrap,
      wordBreak: computed.wordBreak,
      lineBreak: computed.lineBreak,
    });
    probe.textContent = text;
    document.body.appendChild(probe);
    try {
      return measureBreaksOnElement(probe, text, locale);
    } finally {
      probe.remove();
    }
  }
  return measureBreaksOnElement(el, text, locale);
}

function sameBreaks(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Measures soft-wrap UTF-16 break indices of `fullText` against `measureRef`, re-measuring after
 * `document.fonts.ready` and holding render readiness when `holdsReadiness` is true.
 */
export function useComposerWrapBreaks(
  measureRef: RefObject<HTMLParagraphElement | null>,
  fullText: string | undefined,
  locale: Locale,
  holdsReadiness: boolean,
): number[] | null {
  const [wrapBreaks, setWrapBreaks] = useState<number[] | null>(null);

  const measure = useCallback(() => {
    const el = measureRef.current;
    if (!el || !fullText) {
      setWrapBreaks((prev) => (prev === null ? prev : null));
      return;
    }
    const next = measureWrapBreaks(el, fullText, locale);
    setWrapBreaks((prev) => (sameBreaks(prev, next) ? prev : next));
  }, [measureRef, fullText, locale]);

  useLayoutEffect(measure, [measure]);

  useLayoutEffect(() => {
    if (!fullText) return;
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!holdsReadiness && (!fonts || fonts.status === 'loaded')) return;
    const handle = holdsReadiness ? delayRender('composer wrap layout') : null;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      if (handle !== null) continueRender(handle);
    };
    (fonts ? fonts.ready : Promise.resolve()).then(() => {
      if (released) return;
      flushSync(measure);
      release();
    }, release);
    return release;
  }, [holdsReadiness, fullText, measure]);

  return wrapBreaks;
}

// Figma "Composer": `bottom` is the bottom edge of the block including its 10px margins. The field grows upward
// with the typed text (up to COMPOSER.maxLines, newest lines kept in view) and its buttons stay on the last line.
export function Composer(props: {
  bottom: number;
  text: string;
  fullText?: string;
  holdsReadiness?: boolean;
  measureRef?: RefObject<HTMLParagraphElement | null>;
  wrapBreaks?: readonly number[] | null;
  extraHeight?: number;
  caretOpacity: number;
  placeholder: string;
  locale: Locale;
  assetUrl: (path: string) => string;
}): JSX.Element {
  const { text, fullText, holdsReadiness = false, caretOpacity, locale, assetUrl } = props;
  const internalMeasureRef = useRef<HTMLParagraphElement>(null);
  const activeMeasureRef = props.measureRef ?? internalMeasureRef;
  const managesOwnBreaks = props.wrapBreaks === undefined;
  const measuredBreaks = useComposerWrapBreaks(
    activeMeasureRef,
    managesOwnBreaks ? fullText : undefined,
    locale,
    managesOwnBreaks ? holdsReadiness : false,
  );
  const wrapBreaks = managesOwnBreaks ? measuredBreaks : props.wrapBreaks;

  const inputStyle: CSSProperties = {
    margin: 0,
    ...TYPE.body,
    color: text ? COLORS.textPrimary : COLORS.textSecondary,
    whiteSpace: 'pre-wrap',
    ...localeTextStyle(locale),
  };

  const breaks = wrapBreaks ?? [];
  const lines = text ? splitAtWrapBreaks(text, breaks) : [];
  const lineCount = visualLineCount(text, breaks);
  const extraHeight = Math.max(0, props.extraHeight ?? 0);
  const explicitHeight = wrapBreaks !== null || extraHeight > 0;
  // Pin text to the top while growing 1..maxLines so line 1 glides smoothly with the rising pill border
  // without clipping; pin to the bottom when empty (during post-send shrink) or scrolling past maxLines.
  const pinBottom = !text || lineCount > COMPOSER.maxLines;

  return (
    <div
      data-musechat-composer=""
      style={{
        position: 'absolute',
        left: COMPOSER.marginX,
        bottom: SCREEN.height - props.bottom + COMPOSER.marginY,
        width: SCREEN.width - COMPOSER.marginX * 2,
        ...(explicitHeight ? { height: COMPOSER.height + extraHeight } : { minHeight: COMPOSER.height }),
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
          alignSelf: pinBottom ? 'flex-end' : 'flex-start',
          boxSizing: 'border-box',
          padding: `${textInset}px 0`,
          maxHeight: LINE_HEIGHT * COMPOSER.maxLines + textInset * 2,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: pinBottom ? 'flex-end' : 'flex-start',
        }}
      >
        {fullText ? (
          <p
            ref={activeMeasureRef}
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
