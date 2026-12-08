import { useMemo, useRef, type JSX } from 'react';
import { primaryLanguage } from '../../../engine/locale';
import type { Frame, Locale, Participant, Project } from '../../../engine/schema';
import { getAsset, type ResolvedLine } from '../../../engine/timeline';
import { FONT_STACK, langAttr } from '../../../styles/text';
import { useHoldsReadiness } from '../readiness';
import { useThreadLayout } from '../useThreadLayout';
import { HomeIndicator, Header, StatusBar, TabBar } from './Chrome';
import { Composer } from './Composer';
import { Keyboard } from './Keyboard';
import { AgentRow, TYPING_ROW_HEIGHT, UserRow } from './Messages';
import {
  caretBlink,
  chatTimeline,
  keyboardProgress,
  keyPress,
  rowFrames,
  typedText,
  typingPlan,
} from './timeline';
import {
  AVATAR_CROPS,
  type AvatarCrop,
  COLORS,
  COMPOSER,
  COMPOSER_BOTTOM,
  COMPOSER_PLACEHOLDER,
  DEFAULT_HEADER_NAME,
  FONT_VARIATION,
  KEYBOARD,
  MUSE_CHAT_ASSETS,
  SCREEN,
  SLOT,
} from './tokens';

export interface MuseChatProps {
  lines: ResolvedLine[];
  frame: Frame;
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: (path: string) => string;
  // Header label; defaults to "Muse".
  name?: string;
  // Seconds to type the opening user line (default MOTION.typeSeconds; 0 sends it at its inFrame untyped) and the
  // pause before it is sent (default MOTION.sendPauseSeconds).
  typeSeconds?: number;
  sendPauseSeconds?: number;
  // How uneven the typing rhythm is, 0 (even) to 1 (default MOTION.typeVariation), and the seed that picks its
  // random variation (default 0).
  typeVariation?: number;
  typeSeed?: number;
  // Type the opening line over the iOS keyboard of Figma 56:927, which slides away on send (default false: the
  // composer stays docked above the tab bar throughout).
  showKeyboard?: boolean;
  // With the keyboard shown, light up the newest typed key (default true).
  keyPress?: boolean;
}

interface AvatarSource {
  src: string;
  crop?: AvatarCrop;
}

function avatarFor(project: Project, participant: Participant | undefined, assetUrl: (path: string) => string): AvatarSource {
  const asset = getAsset(project, participant?.avatar);
  const path = asset?.path ?? MUSE_CHAT_ASSETS.museAvatar;
  return { src: assetUrl(path), crop: AVATAR_CROPS[path] };
}

// The user's own Muse: the first agent who speaks, else the project's own-Muse participant.
function ownMuse(project: Project, lines: readonly ResolvedLine[]): Participant | undefined {
  return lines.find((l) => l.speaker.kind === 'agent')?.speaker ?? project.participants.find((p) => p.isOwnMuse);
}

// Figma Page 1 user-to-Muse chat (56:927 typing → 54:3475 sent → 56:1599 reply) at SCREEN (393x852) logical px.
// An opening user line is typed into the composer from its inFrame and sent up into a bubble; every later line
// lands at its inFrame and pushes the history up.
export function MuseChat(props: MuseChatProps): JSX.Element {
  const { lines, frame, fps, locale, project, assetUrl } = props;
  const holdsReadiness = useHoldsReadiness();
  const listRef = useRef<HTMLDivElement>(null);
  const layout = useThreadLayout(listRef, holdsReadiness, lines.map((l) => l.id).join('\n'));

  const { typeSeconds, sendPauseSeconds, typeVariation, typeSeed } = props;
  const timeline = useMemo(
    () =>
      chatTimeline(
        lines.map((l) => ({ inFrame: l.inFrame, typing: l.typing, kind: l.speaker.kind })),
        fps,
        { typeSeconds, sendPauseSeconds },
      ),
    [lines, fps, typeSeconds, sendPauseSeconds],
  );
  const { intro } = timeline;
  // With no typing time the opening is simply sent at its inFrame; the composer never takes focus.
  const typed = intro !== null && intro.typeEnd > intro.typeStart;
  const opening = lines[0]?.text ?? '';
  const plan = useMemo(
    () =>
      intro && typed
        ? typingPlan(opening, locale, intro.typeStart, intro.typeEnd - intro.typeStart, { variation: typeVariation, seed: typeSeed })
        : null,
    [intro, typed, opening, locale, typeVariation, typeSeed],
  );

  const showKeyboard = props.showKeyboard === true;
  const keyboard = showKeyboard ? keyboardProgress(frame, intro, fps) : 1;
  const composerBottom = COMPOSER_BOTTOM.keyboard + (COMPOSER_BOTTOM.rest - COMPOSER_BOTTOM.keyboard) * keyboard;
  const keyboardTop = KEYBOARD.top + (SCREEN.height - KEYBOARD.top) * keyboard;
  // Discrete digital composer transitions (character pops, composer clear on send) lock to the shutter
  // center frame so 180° motion-blur sub-frames never ghost half-typed letters, double carets, or
  // double-expose the full typed message over the "Message" placeholder on the send frame.
  const discreteFrame = Math.round(frame);
  const focused = typed && discreteFrame < intro.send;
  const text = focused && plan ? typedText(plan, discreteFrame) : '';
  const caretOpacity = !focused || !intro ? 0 : discreteFrame < intro.typeStart ? caretBlink(frame, intro.typeStart, fps) : 1;
  const press = showKeyboard && focused && plan && props.keyPress !== false ? keyPress(plan, frame, fps) : null;

  const composerTop = composerBottom - COMPOSER.marginY * 2 - COMPOSER.height;
  const listBottom = composerTop - SLOT.paddingBottom;
  const heights = layout ? layout.rows.map((r) => r.height) : [];
  const rows = rowFrames(timeline, heights, TYPING_ROW_HEIGHT, SLOT.gap, frame, fps);

  const muse = avatarFor(project, ownMuse(project, lines), assetUrl);
  const placeholder = COMPOSER_PLACEHOLDER[primaryLanguage(locale)] ?? COMPOSER_PLACEHOLDER.en!;

  return (
    <div
      lang={langAttr(locale)}
      data-thread-screen="museChat"
      style={{
        position: 'relative',
        width: SCREEN.width,
        height: SCREEN.height,
        overflow: 'hidden',
        background: COLORS.background,
        color: COLORS.textPrimary,
        fontFamily: FONT_STACK,
        fontVariationSettings: FONT_VARIATION,
        // Keep macOS CoreText smoothing on 'auto' (matching Composition.tsx): 'antialiased' inside
        // Phone3D's perspective matrix3d layer makes Chromium's Skia GPU compositor toggle stroke
        // weight between frames (~30% bold/thin flash) as the matrix drifts.
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      <TabBar assetUrl={assetUrl} />
      <div
        data-musechat-slot=""
        style={{
          position: 'absolute',
          left: 0,
          top: SLOT.top,
          width: SCREEN.width,
          height: Math.max(0, composerTop - SLOT.top),
          overflow: 'hidden',
        }}
      >
        <div ref={listRef} style={{ position: 'absolute', inset: 0 }}>
          {lines.map((line, i) => {
            const anim = rows[i]!;
            const y = listBottom - anim.offset - anim.height - SLOT.top;
            if (line.speaker.kind === 'user') {
              return <UserRow key={line.id} text={line.text} anim={anim} y={y} locale={locale} />;
            }
            const avatar = avatarFor(project, line.speaker, assetUrl);
            return (
              <AgentRow
                key={line.id}
                text={line.text}
                anim={anim}
                y={y}
                locale={locale}
                fps={fps}
                avatarSrc={avatar.src}
                avatarCrop={avatar.crop}
              />
            );
          })}
        </div>
      </div>
      <Composer
        bottom={composerBottom}
        text={text}
        fullText={typed ? opening : undefined}
        holdsReadiness={holdsReadiness}
        caretOpacity={caretOpacity}
        placeholder={placeholder}
        locale={locale}
        assetUrl={assetUrl}
      />
      {showKeyboard ? <Keyboard top={keyboardTop} press={press} assetUrl={assetUrl} /> : null}
      <Header name={props.name ?? DEFAULT_HEADER_NAME} avatarSrc={muse.src} avatarCrop={muse.crop} assetUrl={assetUrl} />
      <StatusBar assetUrl={assetUrl} />
      <HomeIndicator />
    </div>
  );
}
