import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Rect } from '../../engine/schema';

export interface InlineTypography {
  fontFamily: string;
  /** frame px */
  fontSize: number;
  lineHeight: number | string;
  fontWeight: number;
  letterSpacing?: string;
  textAlign: 'left' | 'center';
  color: string;
  background: string;
  /** frame px */
  padding?: [number, number];
  /** frame px */
  radius?: number;
}

/**
 * Edits stage text in place: a textarea over the text, in its typography, scaled to the stage. Enter or ⌘Enter
 * commits (Shift+Enter adds a line), clicking away commits, Escape cancels.
 */
export function InlineTextEditor({
  rect,
  scale,
  initial,
  type,
  lang,
  onCommit,
  onCancel,
}: {
  /** frame px */
  rect: Rect;
  scale: number;
  initial: string;
  type: InlineTypography;
  lang?: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, rect.height * scale)}px`;
  }, [text, rect.height, scale]);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    const next = text.trim();
    if (commit && next !== initial.trim()) onCommit(next);
    else onCancel();
  };

  const [padY, padX] = type.padding ?? [0, 0];
  const style: CSSProperties = {
    position: 'absolute',
    left: rect.x * scale,
    top: rect.y * scale,
    width: rect.width * scale,
    minHeight: rect.height * scale,
    boxSizing: 'border-box',
    margin: 0,
    padding: `${padY * scale}px ${padX * scale}px`,
    border: 'none',
    borderRadius: (type.radius ?? 4) * scale,
    outline: '2px solid #FF2D87',
    outlineOffset: 2,
    boxShadow: '0 0 0 6px rgba(255,45,135,0.18)',
    resize: 'none',
    overflow: 'hidden',
    fontFamily: type.fontFamily,
    fontSize: type.fontSize * scale,
    lineHeight: type.lineHeight,
    fontWeight: type.fontWeight,
    letterSpacing: type.letterSpacing,
    textAlign: type.textAlign,
    color: type.color,
    background: type.background,
    userSelect: 'text',
    zIndex: 20,
  };

  return (
    <textarea
      ref={ref}
      autoFocus
      data-testid="inline-text-editor"
      aria-label="Edit text"
      value={text}
      lang={lang}
      spellCheck
      style={style}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(true)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
        } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
          e.preventDefault();
          finish(true);
        }
      }}
    />
  );
}
