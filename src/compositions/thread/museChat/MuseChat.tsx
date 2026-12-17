import { useMemo, useRef, type JSX } from 'react';
import { primaryLanguage } from '../../../engine/locale';
import type { Frame, Locale, Participant, Project } from '../../../engine/schema';
import { getAsset, resolveParticipant, type ResolvedLine } from '../../../engine/timeline';
import { FONT_STACK, langAttr } from '../../../styles/text';
import { useHoldsReadiness } from '../readiness';
import { useThreadLayout } from '../useThreadLayout';
import { HomeIndicator, Header, StatusBar, TabBar } from './Chrome';
import { Composer, useComposerWrapBreaks } from './Composer';
import { Keyboard } from './Keyboard';
import { AgentRow, EYEBROW_ROW_HEIGHT, TYPING_ROW_HEIGHT, UserRow, type AgentEyebrow } from './Messages';
import {
  caretBlink,
  chatTimeline,
  composerExpansion,
  composerWrapStops,
  keyboardProgress,
  keyPress,
  perspectiveKind,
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
  LINE_HEIGHT,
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
  // Header label; defaults to paired Muse displayName when `owner` is set, else "Muse".
  name?: string;
  // Optional participant id representing the owner of this phone (for multi-phone dual perspectives).
  owner?: string;
  // Optional participant ids from the displayed conversation so `ownMuse` can resolve even before an agent speaks.
  conversationParticipants?: readonly string[];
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
  // Show 28px avatars beside both user and Muse message bubbles (default true).
  showChatAvatars?: boolean;
  // Show Figma 145:2314 eyebrows above Muse bubbles when present on a line (default true).
  showEyebrow?: boolean;
  // Show the human portrait photo inside the eyebrow (default true; false renders a crisp 16px circular initial monogram badge instead).
  showEyebrowAvatar?: boolean;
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

function optionalAvatarFor(project: Project, assetId: string | undefined, assetUrl: (path: string) => string): AvatarSource | undefined {
  const asset = getAsset(project, assetId);
  if (!asset) return undefined;
  return { src: assetUrl(asset.path), crop: AVATAR_CROPS[asset.path] };
}

function deriveEyebrowInitial(project: Project, eyebrow: NonNullable<ResolvedLine['eyebrow']>): string | undefined {
  const explicit = eyebrow.initial?.trim();
  if (explicit) return explicit.slice(0, 2).toUpperCase();
  const highlight = eyebrow.highlight?.trim();
  if (highlight) return highlight[0]!.toUpperCase();
  if (eyebrow.avatar) {
    const byOwner = project.participants.find((p) => p.ownerAvatar === eyebrow.avatar && p.ownerLabel.trim());
    if (byOwner) return byOwner.ownerLabel.trim()[0]!.toUpperCase();
    const byUser = project.participants.find((p) => p.kind === 'user' && p.avatar === eyebrow.avatar && p.displayName.trim());
    if (byUser) return byUser.displayName.trim()[0]!.toUpperCase();
  }
  return undefined;
}

function resolveEyebrow(
  project: Project,
  line: ResolvedLine,
  assetUrl: (path: string) => string,
  showEyebrow: boolean,
  showEyebrowAvatar: boolean,
): AgentEyebrow | undefined {
  if (!showEyebrow || !line.eyebrow) return undefined;
  const av = showEyebrowAvatar ? optionalAvatarFor(project, line.eyebrow.avatar, assetUrl) : undefined;
  const explicitInitial = line.eyebrow.initial?.trim();
  const initial = av
    ? undefined
    : explicitInitial
      ? explicitInitial.slice(0, 2).toUpperCase()
      : !showEyebrowAvatar && line.eyebrow.avatar
        ? deriveEyebrowInitial(project, line.eyebrow)
        : undefined;
  return {
    text: line.eyebrow.text,
    highlight: line.eyebrow.highlight,
    avatarSrc: av?.src,
    avatarCrop: av?.crop,
    initial,
  };
}

/**
 * Resolves the Muse (agent) shown in the chat header for this phone's perspective.
 * When `owner` is set, prefers the agent paired in this conversation with `owner` so Phone A shows
 * Sara's Muse and Phone B shows Ed's / Dan's Muse cleanly.
 */
function ownMuse(
  project: Project,
  lines: readonly ResolvedLine[],
  owner?: string,
  ownerParticipant?: Participant,
  conversationParticipants?: readonly string[],
): Participant | undefined {
  if (!owner) {
    return lines.find((l) => l.speaker.kind === 'agent')?.speaker ?? project.participants.find((p) => p.isOwnMuse);
  }
  const hasUserLine = lines.some((l) => l.speaker.kind === 'user');
  if (ownerParticipant?.kind === 'agent' && hasUserLine) {
    return ownerParticipant;
  }
  const agentFromLines = lines.find((l) => l.speaker.id !== owner && l.speaker.kind === 'agent')?.speaker;
  if (agentFromLines) return agentFromLines;

  if (conversationParticipants && conversationParticipants.length > 0) {
    const agentFromConv = conversationParticipants
      .filter((id) => id !== owner)
      .map((id) => project.participants.find((p) => p.id === id))
      .find((p): p is Participant => p?.kind === 'agent');
    if (agentFromConv) return agentFromConv;
  }

  for (const conv of project.conversations) {
    if (conv.variant !== 'agent-user') continue;
    const ids = new Set([...conv.participants, ...conv.lines.map((l) => l.speaker)]);
    if (!ids.has(owner)) continue;
    for (const id of ids) {
      if (id === owner) continue;
      const p = project.participants.find((part) => part.id === id);
      if (p?.kind === 'agent') return p;
    }
  }

  const ownerName = ownerParticipant?.displayName.trim().toLowerCase();
  if (ownerName) {
    const byOwnerLabel = project.participants.find(
      (p) => p.kind === 'agent' && p.ownerLabel.toLowerCase().includes(ownerName),
    );
    if (byOwnerLabel) return byOwnerLabel;
  }

  return (
    lines.find((l) => l.speaker.id !== owner)?.speaker ??
    project.participants.find((p) => p.isOwnMuse)
  );
}

// Figma Page 1 user-to-Muse chat (56:927 typing → 54:3475 sent → 56:1599 reply) at SCREEN (393x852) logical px.
// An opening user line is typed into the composer from its inFrame and sent up into a bubble; every later line
// lands at its inFrame and pushes the history up.
export function MuseChat(props: MuseChatProps): JSX.Element {
  const { lines, frame, fps, locale, project, assetUrl, owner, conversationParticipants } = props;
  const showChatAvatars = props.showChatAvatars !== false;
  const showEyebrow = props.showEyebrow !== false;
  const showEyebrowAvatar = props.showEyebrowAvatar !== false;
  const holdsReadiness = useHoldsReadiness();
  const listRef = useRef<HTMLDivElement>(null);
  const composerMeasureRef = useRef<HTMLParagraphElement>(null);
  const layoutKey = `${lines.map((l) => l.id).join('\n')}|${showChatAvatars ? 1 : 0}${showEyebrow ? 1 : 0}${showEyebrowAvatar ? 1 : 0}`;
  const layout = useThreadLayout(listRef, holdsReadiness, layoutKey);

  const ownerParticipant = useMemo(
    () => (owner ? project.participants.find((p) => p.id === owner) : undefined),
    [project.participants, owner],
  );
  const hasUserLine = useMemo(() => lines.some((l) => l.speaker.kind === 'user'), [lines]);
  const lineKinds = useMemo(
    () => lines.map((l) => perspectiveKind(l, owner, ownerParticipant, hasUserLine)),
    [lines, owner, ownerParticipant, hasUserLine],
  );

  const { typeSeconds, sendPauseSeconds, typeVariation, typeSeed } = props;
  const timeline = useMemo(
    () =>
      chatTimeline(
        lines.map((l, i) => ({ inFrame: l.inFrame, typing: l.typing, kind: lineKinds[i]! })),
        fps,
        { typeSeconds, sendPauseSeconds },
      ),
    [lines, lineKinds, fps, typeSeconds, sendPauseSeconds],
  );
  const { intro } = timeline;
  // With no typing time the opening is simply sent at its inFrame; the composer never takes focus.
  const typed = intro !== null && intro.typeEnd > intro.typeStart;
  const opening = intro ? (lines[intro.lineIndex]?.text ?? '') : '';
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
  const focused =
    typed &&
    intro !== null &&
    (intro.lineIndex === 0 ? discreteFrame < intro.send : discreteFrame >= intro.typeStart && discreteFrame < intro.send);
  const text = focused && plan ? typedText(plan, discreteFrame) : '';
  const caretOpacity = !focused || !intro ? 0 : discreteFrame < intro.typeStart ? caretBlink(frame, intro.typeStart, fps) : 1;
  const press = showKeyboard && focused && plan && props.keyPress !== false ? keyPress(plan, frame, fps) : null;

  const eyebrows = useMemo(() => {
    const seenEyebrows = new Set<string>();
    return lines.map((line, i) => {
      if (lineKinds[i] !== 'agent') return undefined;
      const resolved = resolveEyebrow(project, line, assetUrl, showEyebrow, showEyebrowAvatar);
      if (!resolved) return undefined;
      const key = resolved.text.trim().toLowerCase();
      if (key && seenEyebrows.has(key)) return undefined;
      if (key) seenEyebrows.add(key);
      return resolved;
    });
  }, [lines, lineKinds, project, assetUrl, showEyebrow, showEyebrowAvatar]);
  const typingHeights = useMemo(
    () => eyebrows.map((eyebrow) => (eyebrow ? TYPING_ROW_HEIGHT + EYEBROW_ROW_HEIGHT : TYPING_ROW_HEIGHT)),
    [eyebrows],
  );

  const wrapBreaks = useComposerWrapBreaks(composerMeasureRef, typed ? opening : undefined, locale, holdsReadiness);
  const wrapStops = useMemo(
    () => composerWrapStops(plan, intro, wrapBreaks ?? [], LINE_HEIGHT, COMPOSER.maxLines),
    [plan, intro, wrapBreaks],
  );
  const { growExtra, pillExtra } = composerExpansion(frame, intro, wrapStops, fps);

  const restComposerTop = composerBottom - COMPOSER.marginY * 2 - COMPOSER.height;
  const composerTop = restComposerTop - pillExtra;
  const listBottom = restComposerTop - SLOT.paddingBottom;
  const heights = layout ? layout.rows.map((r) => r.height) : [];
  const rows = rowFrames(timeline, heights, typingHeights, SLOT.gap, frame, fps, growExtra);

  const pairedMuse = ownMuse(project, lines, owner, ownerParticipant, conversationParticipants);
  const muse = avatarFor(project, pairedMuse, assetUrl);
  const headerName = props.name ?? (owner && pairedMuse ? resolveParticipant(project, pairedMuse.id, locale).displayName : DEFAULT_HEADER_NAME);
  const placeholder = COMPOSER_PLACEHOLDER[primaryLanguage(locale)] ?? COMPOSER_PLACEHOLDER.en!;

  return (
    <div
      lang={langAttr(locale)}
      data-thread-screen="museChat"
      data-phone-owner={owner}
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
            if (lineKinds[i] === 'user') {
              const userAvatar = showChatAvatars
                ? optionalAvatarFor(project, line.speaker.avatar ?? line.speaker.ownerAvatar, assetUrl)
                : undefined;
              return (
                <UserRow
                  key={line.id}
                  text={line.text}
                  anim={anim}
                  y={y}
                  locale={locale}
                  assetUrl={assetUrl}
                  avatarSrc={userAvatar?.src}
                  avatarCrop={userAvatar?.crop}
                />
              );
            }
            const avatar = showChatAvatars ? avatarFor(project, line.speaker, assetUrl) : undefined;
            const eyebrow = eyebrows[i];
            return (
              <AgentRow
                key={line.id}
                text={line.text}
                anim={anim}
                y={y}
                locale={locale}
                fps={fps}
                avatarSrc={avatar?.src}
                avatarCrop={avatar?.crop}
                bubbleFill={line.speaker.color?.bubbleFill}
                bubbleText={line.speaker.color?.bubbleText}
                eyebrow={eyebrow}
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
        measureRef={composerMeasureRef}
        wrapBreaks={wrapBreaks}
        extraHeight={pillExtra}
        caretOpacity={caretOpacity}
        placeholder={placeholder}
        locale={locale}
        assetUrl={assetUrl}
      />
      {showKeyboard ? <Keyboard top={keyboardTop} press={press} assetUrl={assetUrl} /> : null}
      <Header name={headerName} avatarSrc={muse.src} avatarCrop={muse.crop} assetUrl={assetUrl} />
      <StatusBar assetUrl={assetUrl} />
      <HomeIndicator />
    </div>
  );
}
