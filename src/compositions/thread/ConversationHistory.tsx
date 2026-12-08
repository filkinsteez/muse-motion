import { useRef, type CSSProperties, type JSX } from 'react';
import type { Frame, Locale, Project } from '../../engine/schema';
import { getAsset, type ResolvedLine } from '../../engine/timeline';
import { FONT_STACK, langAttr } from '../../styles/text';
import {
  buildScrollStops,
  footerOpacity,
  footerStartFrame,
  rowAnimation,
  scrollAt,
  scrollFrames,
  THREAD_SCROLL_GEOMETRY,
} from './animation';
import { Footer } from './Footer';
import { MessageRow } from './MessageRow';
import { NavBar } from './NavBar';
import { PlaceholderLabel } from './PlaceholderLabel';
import { useHoldsReadiness } from './readiness';
import {
  AVATAR_FRAMING,
  COLORS,
  DEFAULT_AVATAR_FRAMING,
  DEFAULT_TITLE,
  FONT_VARIATION,
  FRAME,
  ICONS,
  LIST,
  PLACEHOLDER_USER_CHAT,
  SHEET,
  TYPING_ROW_HEIGHT,
} from './tokens';
import { useThreadLayout } from './useThreadLayout';

export interface ConversationHistoryProps {
  lines: ResolvedLine[];
  frame: Frame;
  fps: number;
  locale: Locale;
  variant: 'agent-agent' | 'agent-user';
  title?: string;
  project: Project;
  assetUrl: (path: string) => string;
  showPlaceholderLabel: boolean;
}

// Figma 0:106 "Conversation History" at THREAD_SCREEN (393x852) logical px. Rows enter at their inFrame,
// stay on screen past outFrame (it is history), and the list follows the newest row.
export function ConversationHistory(props: ConversationHistoryProps): JSX.Element {
  const { lines, frame, fps, locale, variant, project, assetUrl } = props;
  const holdsReadiness = useHoldsReadiness();
  const listRef = useRef<HTMLDivElement>(null);
  const layout = useThreadLayout(listRef, holdsReadiness, lines.map((l) => l.id).join('\n'));

  // The footer copy speaks about an exchange "between your Muses", so it only belongs to agent-agent threads.
  const footerStart = variant === 'agent-agent' ? footerStartFrame(lines) : null;
  const stops = layout ? buildScrollStops(lines, layout, TYPING_ROW_HEIGHT, footerStart) : [];
  const scroll = scrollAt(frame, stops, scrollFrames(fps), THREAD_SCROLL_GEOMETRY);
  const starSrc = assetUrl(ICONS.star);
  const sheetBox: CSSProperties = { position: 'absolute', left: 0, top: SHEET.top, width: FRAME.width, height: SHEET.height };

  return (
    <div
      lang={langAttr(locale)}
      data-thread-screen="conversationHistory"
      style={{
        position: 'relative',
        width: FRAME.width,
        height: FRAME.height,
        overflow: 'hidden',
        background: COLORS.background,
        color: COLORS.textPrimary,
        fontFamily: FONT_STACK,
        fontVariationSettings: FONT_VARIATION,
        // Keep 'auto' (matching Composition.tsx): 'antialiased' inside Phone3D's matrix3d layer
        // makes Chromium's Skia GPU compositor toggle macOS CoreText stroke weight between frames.
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      <div aria-hidden style={{ position: 'absolute', inset: 0, background: COLORS.scrim }} />
      <div
        aria-hidden
        style={{
          ...sheetBox,
          borderTopLeftRadius: SHEET.radius,
          borderTopRightRadius: SHEET.radius,
          boxShadow: SHEET.shadow,
        }}
      />
      <div data-thread-sheet="" style={{ ...sheetBox, clipPath: SHEET.clip }}>
        <div aria-hidden style={{ position: 'absolute', inset: -SHEET.backdropBleed, background: COLORS.sheet }} />
        <div
          ref={listRef}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: FRAME.width,
            boxSizing: 'border-box',
            padding: `${LIST.paddingTop}px ${LIST.paddingX}px ${LIST.paddingBottom}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: LIST.gap,
            transform: `translateY(${LIST.topInset - scroll}px)`,
          }}
        >
          {lines.map((line) => {
            const asset = getAsset(project, line.speaker.avatar);
            return (
              <MessageRow
                key={line.id}
                line={line}
                anim={rowAnimation(line, frame)}
                avatarSrc={asset ? assetUrl(asset.path) : undefined}
                avatarFraming={(asset && AVATAR_FRAMING[asset.path]) || DEFAULT_AVATAR_FRAMING}
                starSrc={starSrc}
                fps={fps}
                locale={locale}
              />
            );
          })}
          {footerStart !== null ? <Footer opacity={footerOpacity(frame, footerStart)} locale={locale} project={project} /> : null}
        </div>
        <NavBar
          title={props.title ?? DEFAULT_TITLE}
          locale={locale}
          leadingIconSrc={assetUrl(ICONS.chevronLeft)}
          trailingIconSrc={assetUrl(ICONS.x)}
        />
      </div>
      {variant === 'agent-user' && props.showPlaceholderLabel ? <PlaceholderLabel text={PLACEHOLDER_USER_CHAT} /> : null}
    </div>
  );
}
