import type { CSSProperties, JSX, ReactNode } from 'react';
import { EASINGS } from '../../../engine/easing';
import type { Frame, Locale, Participant, Project } from '../../../engine/schema';
import { getAsset } from '../../../engine/timeline';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { AVATAR_CROPS, type AvatarCrop } from '../../thread/museChat/tokens';
import { ReadyImage } from '../../thread/ReadyImage';
import { lerp } from '../familyHub/timeline';
import { enterStyle, phase, springPop } from '../motion';
import { COLORS as SPACE_COLORS, TYPE_PLACEHOLDER } from '../tokens';
import { museNetworkCopy, type MuseNetworkAvatarMode, type MuseNetworkCopy } from './copy';
import {
  MUSE_NETWORK_STATE_PROGRESS,
  museNetworkProgress,
  type MuseNetworkProgress,
  type MuseNetworkState,
} from './timeline';
import {
  MN_ACTIVITY,
  MN_ASSETS,
  MN_BODY,
  MN_COLORS,
  MN_CONNECTIONS,
  MN_MONOGRAM,
  MN_MONOGRAM_FALLBACK_TONES,
  MN_NAMED_MONOGRAM_TONES,
  MN_NAV,
  MN_SCREEN,
  MN_SPACE_ICON_TONES,
  MN_TAB_BAR,
  MN_TYPE,
  type MonogramTone,
} from './tokens';

type AssetUrl = (path: string) => string;

export interface MuseNetworkSpaceProps {
  frame: Frame; // space clock
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string; // scopes `space:<beatId>:<key>` copy overrides
  animate?: boolean; // default true; false shows `state` at every frame
  state?: MuseNetworkState; // static state when animate is false (default 'connected')
  placeholderReason?: string;
}

interface ResolvedAvatar {
  src: string;
  crop?: AvatarCrop;
  fromProject: boolean;
}

interface ResolvedMonogram {
  initial: string;
  tone: MonogramTone;
}

type ConnectionUserAvatar =
  | { kind: 'image'; src: string }
  | { kind: 'monogram'; monogram: ResolvedMonogram };

type ActivityAvatar =
  | { kind: 'image'; src: string; crop?: AvatarCrop; border?: boolean; source?: 'project' | 'figma' }
  | { kind: 'monogram'; monogram: ResolvedMonogram };

type SpaceIconKind = keyof typeof MN_SPACE_ICON_TONES;

type AttachmentThumb =
  | { kind: 'rawImage'; src: string; dataThumb?: string }
  | { kind: 'roundedPhoto'; src: string; dataThumb?: string }
  | { kind: 'softIcon'; icon: SpaceIconKind };

function assertNever(value: never): never {
  throw new Error(`Unhandled MuseNetworkSpace variant: ${String(value)}`);
}

function figmaAvatar(src: string): ResolvedAvatar {
  return { src, crop: undefined, fromProject: false };
}

function resolveParticipantAvatar(
  project: Project,
  participant: Participant | undefined,
  assetUrl: AssetUrl,
): ResolvedAvatar | undefined {
  const asset = getAsset(project, participant?.avatar);
  if (!asset?.path) return undefined;
  return {
    src: assetUrl(asset.path),
    crop: AVATAR_CROPS[asset.path],
    fromProject: true,
  };
}

function resolveHeaderAvatar(project: Project, assetUrl: AssetUrl): ResolvedAvatar {
  const own = project.participants.find((p) => p.isOwnMuse);
  return resolveParticipantAvatar(project, own, assetUrl) ?? figmaAvatar(assetUrl(MN_ASSETS.museJolly));
}

function resolveMuseAvatars(
  project: Project,
  assetUrl: AssetUrl,
  avatarMode: MuseNetworkAvatarMode,
): {
  pair1: ResolvedAvatar;
  pair2: ResolvedAvatar;
  pair3: ResolvedAvatar;
  activityJolly: ResolvedAvatar;
} {
  switch (avatarMode) {
    case 'photo':
      return {
        pair1: figmaAvatar(assetUrl(MN_ASSETS.museNicole)),
        pair2: figmaAvatar(assetUrl(MN_ASSETS.museKatie)),
        pair3: figmaAvatar(assetUrl(MN_ASSETS.museJolly)),
        activityJolly: figmaAvatar(assetUrl(MN_ASSETS.jollyActivity)),
      };
    case 'monogram': {
      const otherAgents: ResolvedAvatar[] = [];
      const ownAgents: ResolvedAvatar[] = [];
      for (const participant of project.participants) {
        if (participant.kind !== 'agent') continue;
        const resolved = resolveParticipantAvatar(project, participant, assetUrl);
        if (!resolved) continue;
        if (participant.isOwnMuse) ownAgents.push(resolved);
        else otherAgents.push(resolved);
      }
      const connectionAgents = [...otherAgents, ...ownAgents];
      return {
        pair1: connectionAgents[0] ?? figmaAvatar(assetUrl(MN_ASSETS.museNicole)),
        pair2: connectionAgents[1] ?? figmaAvatar(assetUrl(MN_ASSETS.museKatie)),
        pair3: connectionAgents[2] ?? figmaAvatar(assetUrl(MN_ASSETS.museJolly)),
        activityJolly: ownAgents[0] ?? otherAgents[0] ?? figmaAvatar(assetUrl(MN_ASSETS.jollyActivity)),
      };
    }
    default:
      return assertNever(avatarMode);
  }
}

function avatarImageStyle(crop?: AvatarCrop): CSSProperties {
  return {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    display: 'block',
    ...(crop
      ? {
          transformOrigin: `${crop.x * 100}% ${crop.y * 100}%`,
          transform: `translate(${(0.5 - crop.x) * 100}%, ${(0.5 - crop.y) * 100}%) scale(${crop.zoom})`,
        }
      : null),
  };
}

function firstInitialChar(value: string): string | undefined {
  const match = value.match(/[\p{L}\p{N}]/u)?.[0];
  if (match) return match.toLocaleUpperCase();
  const firstCodePoint = Array.from(value)[0];
  return firstCodePoint ? firstCodePoint.toLocaleUpperCase() : undefined;
}

function extractInitial(name: string, project: Project): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  if (trimmed.toLowerCase() === 'you') {
    const userDisplayName = project.participants.find((p) => p.kind === 'user')?.displayName.trim();
    if (userDisplayName && userDisplayName.toLowerCase() !== 'you') {
      const userInitial = firstInitialChar(userDisplayName);
      if (userInitial) return userInitial;
    }
  }
  return firstInitialChar(trimmed) ?? '?';
}

function normalizeNameToken(name: string): string {
  const firstWord = name.trim().split(/\s+/)[0] ?? '';
  return firstWord
    .replace(/[’']s$/i, '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .toLowerCase();
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function resolveMonogram(name: string, project: Project): ResolvedMonogram {
  const token = normalizeNameToken(name);
  const named = MN_NAMED_MONOGRAM_TONES[token];
  const tone =
    named ??
    MN_MONOGRAM_FALLBACK_TONES[hashString(name.trim().toLowerCase()) % MN_MONOGRAM_FALLBACK_TONES.length];
  return {
    initial: extractInitial(name, project),
    tone,
  };
}

function parseSoftIconKind(raw: string): SpaceIconKind | undefined {
  switch (raw) {
    case 'icon':
    case 'calendar':
    case 'home':
    case 'mountain':
      return raw;
    default:
      return undefined;
  }
}

function resolveSpaceAttachmentThumb(
  project: Project,
  spaceImageAsset: string,
  assetUrl: AssetUrl,
): AttachmentThumb {
  const trimmed = spaceImageAsset.trim();
  if (!trimmed) {
    return { kind: 'rawImage', src: assetUrl(MN_ASSETS.spaceGarden), dataThumb: 'figma' };
  }
  const softIcon = parseSoftIconKind(trimmed.toLowerCase());
  if (softIcon) {
    return { kind: 'softIcon', icon: softIcon };
  }
  const asset = getAsset(project, trimmed);
  if (asset?.path) {
    return { kind: 'roundedPhoto', src: assetUrl(asset.path), dataThumb: 'asset' };
  }
  if (trimmed.startsWith('assets/')) {
    return { kind: 'roundedPhoto', src: assetUrl(trimmed), dataThumb: 'asset' };
  }
  return { kind: 'softIcon', icon: 'icon' };
}

const easeOut = EASINGS.easeOutCubic;

function MonogramAvatar(props: {
  name: string;
  monogram: ResolvedMonogram;
  size: number;
  textStyle: CSSProperties;
}): JSX.Element {
  const { name, monogram, size, textStyle } = props;
  return (
    <div
      role="img"
      aria-label={name}
      data-mn-monogram={monogram.initial}
      style={{
        position: 'relative',
        width: size,
        height: size,
        boxSizing: 'border-box',
        borderRadius: 9999,
        background: monogram.tone.bg,
        border: `${MN_MONOGRAM.ringWidth}px solid ${MN_MONOGRAM.ringColor}`,
        boxShadow: MN_MONOGRAM.outerShadow,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        userSelect: 'none',
      }}
    >
      <span
        style={{
          ...MN_TYPE.monogram,
          color: monogram.tone.text,
          lineHeight: 1,
          textAlign: 'center',
          ...textStyle,
        }}
      >
        {monogram.initial}
      </span>
    </div>
  );
}

function SpaceIconCard(props: { icon: SpaceIconKind }): JSX.Element {
  const { icon } = props;
  const tone = MN_SPACE_ICON_TONES[icon];
  let glyph: JSX.Element;
  switch (icon) {
    case 'calendar':
      glyph = (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" stroke={tone.stroke} strokeWidth="1.7" />
          <path d="M6.5 2.75V5.5M13.5 2.75V5.5M3.5 8.5H16.5" stroke={tone.stroke} strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="7.5" cy="12.5" r="1" fill={tone.stroke} />
          <circle cx="10" cy="12.5" r="1" fill={tone.stroke} />
          <circle cx="12.5" cy="12.5" r="1" fill={tone.stroke} />
        </svg>
      );
      break;
    case 'home':
      glyph = (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M3.5 9.2L10 3.7L16.5 9.2V15.5C16.5 16.05 16.05 16.5 15.5 16.5H4.5C3.95 16.5 3.5 16.05 3.5 15.5V9.2Z"
            stroke={tone.stroke}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M8 16.5V11.8H12V16.5" stroke={tone.stroke} strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
      );
      break;
    case 'mountain':
      glyph = (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M2.5 15.5L8.2 6.8L12.1 12.4L14.3 9.4L17.5 15.5H2.5Z"
            stroke={tone.stroke}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <circle cx="14.5" cy="5.5" r="1.4" fill={tone.stroke} />
        </svg>
      );
      break;
    case 'icon':
      glyph = (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="3.5" y="3.5" width="5.5" height="5.5" rx="1.6" stroke={tone.stroke} strokeWidth="1.7" />
          <rect x="11" y="3.5" width="5.5" height="5.5" rx="1.6" stroke={tone.stroke} strokeWidth="1.7" />
          <rect x="3.5" y="11" width="5.5" height="5.5" rx="1.6" stroke={tone.stroke} strokeWidth="1.7" />
          <rect x="11" y="11" width="5.5" height="5.5" rx="1.6" stroke={tone.stroke} strokeWidth="1.7" />
        </svg>
      );
      break;
    default:
      return assertNever(icon);
  }

  return (
    <div
      data-mn-space-thumb="icon"
      data-mn-space-icon={icon}
      style={{
        position: 'relative',
        width: MN_ACTIVITY.attachmentThumbSize,
        height: MN_ACTIVITY.attachmentThumbSize,
        boxSizing: 'border-box',
        borderRadius: MN_ACTIVITY.attachmentIconRadius,
        background: tone.bg,
        border: `1px solid ${MN_COLORS.mediaStroke}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {glyph}
    </div>
  );
}

function NavCircleButton(props: { id: string; iconSrc: string; label: string }): JSX.Element {
  return (
    <div
      data-mn={props.id}
      role="img"
      aria-label={props.label}
      style={{
        position: 'relative',
        width: MN_NAV.buttonSize,
        height: MN_NAV.buttonSize,
        boxSizing: 'border-box',
        padding: MN_NAV.buttonPadding,
        borderRadius: 9999,
        background: MN_COLORS.buttonBg,
        border: `${MN_NAV.buttonBorderWidth}px solid ${MN_COLORS.divider}`,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <ReadyImage
        src={props.iconSrc}
        style={{
          position: 'relative',
          display: 'block',
          width: MN_NAV.iconSize,
          height: MN_NAV.iconSize,
          flexShrink: 0,
        }}
      />
    </div>
  );
}

function TopNavBar(props: {
  copy: MuseNetworkCopy;
  avatar: ResolvedAvatar;
  assetUrl: AssetUrl;
  textStyle: CSSProperties;
}): JSX.Element {
  const { copy, avatar, assetUrl, textStyle } = props;
  return (
    <div
      data-mn="nav"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: MN_SCREEN.width,
        boxSizing: 'border-box',
        padding: `${MN_NAV.paddingTop}px ${MN_NAV.paddingX}px ${MN_NAV.paddingBottom}px`,
        display: 'grid',
        gridTemplateColumns: `${MN_NAV.sideColWidth}px minmax(0, 1fr) ${MN_NAV.sideColWidth}px`,
        columnGap: MN_NAV.columnGap,
        alignItems: 'start',
        pointerEvents: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifySelf: 'stretch' }}>
        <NavCircleButton id="nav-leading" iconSrc={assetUrl(MN_ASSETS.navMenu)} label={copy.menu} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', isolation: 'isolate', width: '100%' }}>
        <div
          data-mn="header-avatar"
          data-mn-avatar-source={avatar.fromProject ? 'project' : 'figma'}
          style={{
            position: 'relative',
            width: MN_NAV.avatarSize,
            height: MN_NAV.avatarSize,
            marginBottom: MN_NAV.avatarOverlapBottom,
            borderRadius: 9999,
            overflow: 'hidden',
            background: MN_COLORS.avatarBg,
            boxShadow: MN_COLORS.headerAvatarShadow,
            flexShrink: 0,
            zIndex: 2,
          }}
        >
          <ReadyImage
            src={avatar.src}
            style={avatarImageStyle(avatar.crop)}
          />
        </div>
        <div
          data-mn="header-status"
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            overflow: 'hidden',
            padding: `${MN_NAV.statusPaddingY}px ${MN_NAV.statusPaddingX}px`,
            borderRadius: MN_NAV.statusRadius,
            flexShrink: 0,
            zIndex: 1,
          }}
        >
          <p
            style={{
              position: 'relative',
              margin: 0,
              ...MN_TYPE.botName,
              color: MN_COLORS.textPrimary,
              whiteSpace: 'nowrap',
              ...textStyle,
            }}
          >
            {copy.botName}
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifySelf: 'stretch' }}>
        <NavCircleButton id="nav-trailing" iconSrc={assetUrl(MN_ASSETS.navShare)} label={copy.share} />
      </div>
    </div>
  );
}

function ConnectionPair(props: {
  id: string;
  name: string;
  userAvatar: ConnectionUserAvatar;
  museAvatar: ResolvedAvatar;
  t: number;
  textStyle: CSSProperties;
}): JSX.Element {
  const { id, name, userAvatar, museAvatar, t, textStyle } = props;
  const museAlpha = phase(t, 0, 0.5, easeOut);
  const musePop = springPop(phase(t, 0, 1, (x) => x));
  const userAngle = lerp(0, MN_CONNECTIONS.userTiltDeg, phase(t, 0, 0.85, easeOut));
  const museAngle = lerp(-4, MN_CONNECTIONS.museTiltDeg, phase(t, 0.05, 1, easeOut));
  const museScale = t >= 1 ? 1 : lerp(0.62, 1, musePop);
  const museShiftY = t >= 1 ? 0 : lerp(5, 0, phase(t, 0, 0.85, easeOut));

  let userBubble: JSX.Element;
  switch (userAvatar.kind) {
    case 'image':
      userBubble = (
        <div
          style={{
            position: 'relative',
            width: MN_CONNECTIONS.bubbleSize,
            height: MN_CONNECTIONS.bubbleSize,
            borderRadius: 40,
            overflow: 'hidden',
            background: MN_COLORS.surfaceSecondary,
          }}
        >
          <ReadyImage
            src={userAvatar.src}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        </div>
      );
      break;
    case 'monogram':
      userBubble = (
        <MonogramAvatar
          name={name}
          monogram={userAvatar.monogram}
          size={MN_CONNECTIONS.bubbleSize}
          textStyle={textStyle}
        />
      );
      break;
    default:
      return assertNever(userAvatar);
  }

  return (
    <div
      data-mn={id}
      style={{
        position: 'relative',
        width: MN_CONNECTIONS.itemWidth,
        height: MN_CONNECTIONS.itemHeight,
        flexShrink: 0,
      }}
    >
      <div style={{ position: 'relative', width: MN_CONNECTIONS.itemWidth, height: MN_CONNECTIONS.groupHeight }}>
        <div
          style={{
            position: 'absolute',
            left: MN_CONNECTIONS.userLeft,
            top: MN_CONNECTIONS.userTop,
            width: MN_CONNECTIONS.bubbleBox,
            height: MN_CONNECTIONS.bubbleBox,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div style={{ flex: 'none', transform: `rotate(${userAngle}deg)` }}>{userBubble}</div>
        </div>

        {t > 0 ? (
          <div
            data-mn={`${id}-muse`}
            data-mn-avatar-source={museAvatar.fromProject ? 'project' : 'figma'}
            style={{
              position: 'absolute',
              left: MN_CONNECTIONS.museLeft,
              top: MN_CONNECTIONS.museTop,
              width: MN_CONNECTIONS.bubbleBox,
              height: MN_CONNECTIONS.bubbleBox,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: museAlpha < 1 ? museAlpha : undefined,
            }}
          >
            <div
              style={{
                flex: 'none',
                transform:
                  t >= 1
                    ? `rotate(${MN_CONNECTIONS.museTiltDeg}deg)`
                    : `translate(0, ${museShiftY}px) rotate(${museAngle}deg) scale(${museScale})`,
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: MN_CONNECTIONS.bubbleSize,
                  height: MN_CONNECTIONS.bubbleSize,
                  boxSizing: 'border-box',
                  borderRadius: 40,
                  border: `${MN_CONNECTIONS.museBorderWidth}px solid ${MN_COLORS.mediaStroke}`,
                  boxShadow: MN_COLORS.museAvatarShadow,
                  background: MN_COLORS.avatarBg,
                  overflow: 'hidden',
                }}
              >
                <ReadyImage src={museAvatar.src} style={avatarImageStyle(museAvatar.crop)} />
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <p
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: MN_CONNECTIONS.labelTop,
          margin: 0,
          ...MN_TYPE.caption1,
          color: MN_COLORS.textPrimary,
          textAlign: 'center',
          whiteSpace: 'nowrap',
          ...textStyle,
        }}
      >
        {name}
      </p>
    </div>
  );
}

function EllipsisButton(props: { src: string; label: string }): JSX.Element {
  return (
    <div
      role="img"
      aria-label={props.label}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: MN_ACTIVITY.ellipsisSize,
        height: MN_ACTIVITY.ellipsisSize,
        flexShrink: 0,
      }}
    >
      <div style={{ flex: 'none', transform: 'rotate(-90deg)' }}>
        <ReadyImage
          src={props.src}
          style={{
            display: 'block',
            width: MN_ACTIVITY.ellipsisSize,
            height: MN_ACTIVITY.ellipsisSize,
          }}
        />
      </div>
    </div>
  );
}

function ActivityRow(props: {
  id: string;
  avatar: ActivityAvatar;
  name: string;
  nameEmphasized?: boolean;
  time: string;
  body: string;
  bodyPadBottom?: number;
  ellipsisSrc: string;
  ellipsisLabel: string;
  textStyle: CSSProperties;
  style?: CSSProperties;
  children?: ReactNode;
}): JSX.Element {
  const { textStyle, avatar } = props;
  let avatarNode: JSX.Element;
  switch (avatar.kind) {
    case 'image':
      avatarNode = (
        <div
          data-mn-avatar-source={avatar.source}
          style={{
            position: 'relative',
            width: MN_ACTIVITY.avatarSize,
            height: MN_ACTIVITY.avatarSize,
            boxSizing: 'border-box',
            borderRadius: 44,
            border: avatar.border ? `1px solid ${MN_COLORS.mediaStroke}` : undefined,
            background: MN_COLORS.surfaceSecondary,
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <ReadyImage src={avatar.src} style={avatarImageStyle(avatar.crop)} />
        </div>
      );
      break;
    case 'monogram':
      avatarNode = (
        <MonogramAvatar
          name={props.name}
          monogram={avatar.monogram}
          size={MN_ACTIVITY.avatarSize}
          textStyle={textStyle}
        />
      );
      break;
    default:
      return assertNever(avatar);
  }

  return (
    <div
      data-mn={props.id}
      style={{
        width: '100%',
        boxSizing: 'border-box',
        padding: MN_ACTIVITY.rowPadding,
        borderBottom: `1px solid ${MN_COLORS.divider}`,
        display: 'flex',
        alignItems: 'flex-start',
        gap: MN_ACTIVITY.rowGap,
        overflow: 'hidden',
        flexShrink: 0,
        ...props.style,
      }}
    >
      {avatarNode}

      <div
        style={{
          flex: '1 0 0',
          minWidth: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 2,
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%' }}>
          <p
            style={{
              margin: 0,
              ...(props.nameEmphasized ? MN_TYPE.rowNameEmphasized : MN_TYPE.rowName),
              color: props.nameEmphasized ? MN_COLORS.textPrimary : MN_COLORS.textBlack,
              whiteSpace: 'nowrap',
              flexShrink: 0,
              ...textStyle,
            }}
          >
            {props.name}
          </p>
          <p
            style={{
              margin: 0,
              flex: '1 0 0',
              minWidth: 1,
              ...MN_TYPE.rowTime,
              color: MN_COLORS.textTertiary,
              ...textStyle,
            }}
          >
            {props.time}
          </p>
          <EllipsisButton src={props.ellipsisSrc} label={props.ellipsisLabel} />
        </div>

        <p
          style={{
            margin: 0,
            width: '100%',
            paddingBottom: props.bodyPadBottom ?? 0,
            ...MN_TYPE.rowBody,
            color: MN_COLORS.textSecondary,
            ...textStyle,
          }}
        >
          {props.body}
        </p>

        {props.children}
      </div>
    </div>
  );
}

function AttachmentCard(props: {
  thumb: AttachmentThumb;
  title: string;
  kind: string;
  textStyle: CSSProperties;
}): JSX.Element {
  const { thumb } = props;
  let thumbNode: JSX.Element;
  switch (thumb.kind) {
    case 'rawImage':
      thumbNode = (
        <div
          data-mn-space-thumb={thumb.dataThumb}
          style={{
            position: 'relative',
            width: MN_ACTIVITY.attachmentThumbSize,
            height: MN_ACTIVITY.attachmentThumbSize,
            flexShrink: 0,
          }}
        >
          <ReadyImage
            src={thumb.src}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        </div>
      );
      break;
    case 'roundedPhoto':
      thumbNode = (
        <div
          data-mn-space-thumb={thumb.dataThumb}
          style={{
            position: 'relative',
            width: MN_ACTIVITY.attachmentThumbSize,
            height: MN_ACTIVITY.attachmentThumbSize,
            boxSizing: 'border-box',
            borderRadius: MN_ACTIVITY.attachmentThumbRadius,
            border: `1px solid ${MN_COLORS.mediaStroke}`,
            background: MN_COLORS.surfaceSecondary,
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <ReadyImage
            src={thumb.src}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        </div>
      );
      break;
    case 'softIcon':
      thumbNode = <SpaceIconCard icon={thumb.icon} />;
      break;
    default:
      return assertNever(thumb);
  }

  return (
    <div
      style={{
        width: '100%',
        boxSizing: 'border-box',
        padding: MN_ACTIVITY.attachmentPadding,
        borderRadius: MN_ACTIVITY.attachmentRadius,
        background: MN_COLORS.fillSecondaryElevated,
        display: 'flex',
        alignItems: 'center',
        gap: MN_ACTIVITY.attachmentGap,
        overflow: 'hidden',
      }}
    >
      {thumbNode}
      <div style={{ flex: '1 0 0', minWidth: 1, display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        <p
          style={{
            margin: 0,
            width: '100%',
            ...MN_TYPE.attachmentTitle,
            color: MN_COLORS.textPrimary,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            ...props.textStyle,
          }}
        >
          {props.title}
        </p>
        <p
          style={{
            margin: 0,
            width: '100%',
            ...MN_TYPE.attachmentMeta,
            color: MN_COLORS.textSecondary,
            ...props.textStyle,
          }}
        >
          {props.kind}
        </p>
      </div>
    </div>
  );
}

function FloatingTabBar(props: { assetUrl: AssetUrl }): JSX.Element {
  const tabs: { key: string; icon: string; active?: boolean; size: number }[] = [
    { key: 'chat', icon: MN_ASSETS.tabChat, size: MN_TAB_BAR.iconSize },
    { key: 'news', icon: MN_ASSETS.tabNewspaper, size: MN_TAB_BAR.iconSize },
    { key: 'ideas', icon: MN_ASSETS.tabLightbulb, size: MN_TAB_BAR.iconSize },
    { key: 'tasks', icon: MN_ASSETS.tabSquareCheck, size: MN_TAB_BAR.iconSize },
    { key: 'network', icon: MN_ASSETS.tabNetwork, active: true, size: MN_TAB_BAR.activeIconSize },
  ];

  return (
    <div
      data-mn="tab-bar"
      style={{
        position: 'absolute',
        left: MN_TAB_BAR.left,
        bottom: MN_TAB_BAR.bottom,
        width: MN_TAB_BAR.width,
        boxSizing: 'border-box',
        padding: MN_TAB_BAR.padding,
        borderRadius: 9999,
        background: MN_COLORS.tabBarBg,
        boxShadow: MN_COLORS.tabBarShadow,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        pointerEvents: 'none',
      }}
    >
      {tabs.map((tab) => (
        <div
          key={tab.key}
          style={{
            flex: '1 0 0',
            minWidth: 1,
            height: MN_TAB_BAR.tabHeight,
            borderRadius: 9999,
            background: tab.active ? MN_COLORS.fillSecondaryElevated : undefined,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <ReadyImage
            src={props.assetUrl(tab.icon)}
            style={{
              display: 'block',
              width: tab.size,
              height: tab.size,
              flexShrink: 0,
            }}
          />
        </div>
      ))}
    </div>
  );
}

function humanConnectionAvatar(
  avatarMode: MuseNetworkAvatarMode,
  name: string,
  photoPath: string,
  project: Project,
  assetUrl: AssetUrl,
): ConnectionUserAvatar {
  switch (avatarMode) {
    case 'photo':
      return { kind: 'image', src: assetUrl(photoPath) };
    case 'monogram':
      return { kind: 'monogram', monogram: resolveMonogram(name, project) };
    default:
      return assertNever(avatarMode);
  }
}

function humanActivityAvatar(
  avatarMode: MuseNetworkAvatarMode,
  name: string,
  photoPath: string,
  project: Project,
  assetUrl: AssetUrl,
): ActivityAvatar {
  switch (avatarMode) {
    case 'photo':
      return { kind: 'image', src: assetUrl(photoPath) };
    case 'monogram':
      return { kind: 'monogram', monogram: resolveMonogram(name, project) };
    default:
      return assertNever(avatarMode);
  }
}

// Figma 41:840 ("Muse Network" home screen) at 393x852 logical px with crisp 2D entrance motion.
export function MuseNetworkSpace(props: MuseNetworkSpaceProps): JSX.Element {
  const { locale, assetUrl, project } = props;
  const copy = museNetworkCopy(project, locale, props.beatId);
  const p: MuseNetworkProgress =
    props.animate === false
      ? MUSE_NETWORK_STATE_PROGRESS[props.state ?? 'connected']
      : museNetworkProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  const headerAvatar = resolveHeaderAvatar(project, assetUrl);
  const museAvatars = resolveMuseAvatars(project, assetUrl, copy.avatarMode);
  const spaceThumb = resolveSpaceAttachmentThumb(project, copy.spaceImageAsset, assetUrl);
  const ellipsisSrc = assetUrl(MN_ASSETS.ellipsis);
  const requestEnter = phase(p.activity, 0, 1, easeOut);

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="muse-network"
      data-mn-avatar-mode={copy.avatarMode}
      style={{
        position: 'relative',
        width: MN_SCREEN.width,
        height: MN_SCREEN.height,
        overflow: 'hidden',
        borderRadius: MN_SCREEN.borderRadius,
        background: MN_COLORS.background,
        color: MN_COLORS.textPrimary,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        // Keep 'auto' (matching Composition.tsx): 'antialiased' inside Phone3D's matrix3d layer
        // makes Chromium's Skia GPU compositor toggle macOS CoreText stroke weight between frames.
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      <div
        data-mn="body"
        style={{
          position: 'absolute',
          left: 0,
          top: MN_BODY.top,
          width: MN_SCREEN.width,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          overflow: 'hidden',
        }}
      >
        {/* Title row: Muse Network + EARLY ACCESS pill */}
        <div
          data-mn="title-row"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: `0 ${MN_BODY.paddingX}px 4px`,
            display: 'flex',
            alignItems: 'flex-start',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <p
            style={{
              margin: 0,
              flex: '1 0 0',
              minWidth: 1,
              ...MN_TYPE.header,
              color: MN_COLORS.textPrimary,
              ...textStyle,
            }}
          >
            {copy.title}
          </p>
          {copy.badge.trim() !== '' ? (
            <div
              data-mn="early-access"
              style={{
                height: 28,
                boxSizing: 'border-box',
                padding: '8px 10px',
                borderRadius: 14,
                border: `1px solid ${MN_COLORS.divider}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              <p
                style={{
                  margin: 0,
                  ...MN_TYPE.earlyAccess,
                  color: MN_COLORS.textTertiary,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  ...textStyle,
                }}
              >
                {copy.badge}
              </p>
            </div>
          ) : null}
        </div>

        {/* Connections row: + Connect + up to 3 tilted paired human+Muse connection bubbles */}
        <div
          data-mn="connections"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: MN_CONNECTIONS.padding,
            borderBottom: `1px solid ${MN_COLORS.divider}`,
            display: 'flex',
            alignItems: 'flex-end',
            gap: MN_CONNECTIONS.gap,
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <div
            data-mn="connect"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 6,
              paddingRight: MN_CONNECTIONS.connectPadRight,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: MN_CONNECTIONS.connectSize,
                height: MN_CONNECTIONS.connectSize,
                borderRadius: 40,
                background: MN_COLORS.fillSecondaryElevated,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <ReadyImage
                src={assetUrl(MN_ASSETS.plus)}
                style={{
                  display: 'block',
                  width: MN_CONNECTIONS.connectIconSize,
                  height: MN_CONNECTIONS.connectIconSize,
                }}
              />
            </div>
            <p
              style={{
                margin: 0,
                width: MN_CONNECTIONS.connectSize,
                ...MN_TYPE.caption1,
                color: MN_COLORS.textPrimary,
                textAlign: 'center',
                whiteSpace: 'nowrap',
                ...textStyle,
              }}
            >
              {copy.connect}
            </p>
          </div>

          {copy.connection1.trim() !== '' ? (
            <ConnectionPair
              id="pair-1"
              name={copy.connection1}
              userAvatar={humanConnectionAvatar(copy.avatarMode, copy.connection1, MN_ASSETS.userNicole, project, assetUrl)}
              museAvatar={museAvatars.pair1}
              t={p.pair1}
              textStyle={textStyle}
            />
          ) : null}
          {copy.connection2.trim() !== '' ? (
            <ConnectionPair
              id="pair-2"
              name={copy.connection2}
              userAvatar={humanConnectionAvatar(copy.avatarMode, copy.connection2, MN_ASSETS.userKatie, project, assetUrl)}
              museAvatar={museAvatars.pair2}
              t={p.pair2}
              textStyle={textStyle}
            />
          ) : null}
          {copy.connection3.trim() !== '' ? (
            <ConnectionPair
              id="pair-3"
              name={copy.connection3}
              userAvatar={humanConnectionAvatar(copy.avatarMode, copy.connection3, MN_ASSETS.userJosh, project, assetUrl)}
              museAvatar={museAvatars.pair3}
              t={p.pair3}
              textStyle={textStyle}
            />
          ) : null}
        </div>

        {/* Activity section heading */}
        <div
          data-mn="activity-header"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            paddingLeft: MN_ACTIVITY.headerPaddingLeft,
            paddingTop: MN_ACTIVITY.headerPaddingTop,
            display: 'flex',
            alignItems: 'center',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <p
            style={{
              margin: 0,
              ...MN_TYPE.sectionTitle,
              color: MN_COLORS.textPrimary,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              ...textStyle,
            }}
          >
            {copy.activityTitle}
          </p>
        </div>

        {/* Row 1: Connection request (gently settles in after paired Muses land) */}
        {copy.requestName.trim() !== '' ? (
          <ActivityRow
            id="activity-request"
            avatar={humanActivityAvatar(copy.avatarMode, copy.requestName, MN_ASSETS.userSusan, project, assetUrl)}
            name={copy.requestName}
            time={copy.requestTime}
            body={copy.requestBody}
            bodyPadBottom={8}
            ellipsisSrc={ellipsisSrc}
            ellipsisLabel={copy.more}
            textStyle={textStyle}
            style={requestEnter < 1 ? enterStyle(Math.max(0.25, requestEnter)) : undefined}
          >
            <div style={{ display: 'flex', gap: MN_ACTIVITY.buttonGap, width: '100%' }}>
              <div
                style={{
                  flex: '1 0 0',
                  minWidth: 1,
                  boxSizing: 'border-box',
                  padding: MN_ACTIVITY.buttonPadding,
                  borderRadius: MN_ACTIVITY.buttonRadius,
                  background: MN_COLORS.fillPrimaryInverted,
                  border: `1px solid ${MN_COLORS.divider}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                <p
                  style={{
                    margin: 0,
                    ...MN_TYPE.buttonLabel,
                    color: MN_COLORS.textInverted,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    ...textStyle,
                  }}
                >
                  {copy.accept}
                </p>
              </div>
              <div
                style={{
                  flex: '1 0 0',
                  minWidth: 1,
                  boxSizing: 'border-box',
                  padding: MN_ACTIVITY.buttonPadding,
                  borderRadius: MN_ACTIVITY.buttonRadius,
                  border: `1px solid ${MN_COLORS.divider}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                <p
                  style={{
                    margin: 0,
                    ...MN_TYPE.buttonLabel,
                    color: MN_COLORS.textPrimary,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    ...textStyle,
                  }}
                >
                  {copy.ignore}
                </p>
              </div>
            </div>
          </ActivityRow>
        ) : null}

        {/* Row 2: Shared space */}
        {copy.spaceName.trim() !== '' ? (
          <ActivityRow
            id="activity-space"
            avatar={humanActivityAvatar(copy.avatarMode, copy.spaceName, MN_ASSETS.userSara, project, assetUrl)}
            name={copy.spaceName}
            time={copy.spaceTime}
            body={copy.spaceBody}
            bodyPadBottom={8}
            ellipsisSrc={ellipsisSrc}
            ellipsisLabel={copy.more}
            textStyle={textStyle}
          >
            <AttachmentCard
              thumb={spaceThumb}
              title={copy.spaceCardTitle}
              kind={copy.spaceCardKind}
              textStyle={textStyle}
            />
          </ActivityRow>
        ) : null}

        {/* Row 3: Shared file */}
        {copy.fileName.trim() !== '' ? (
          <ActivityRow
            id="activity-file"
            avatar={humanActivityAvatar(copy.avatarMode, copy.fileName, MN_ASSETS.userJosh, project, assetUrl)}
            name={copy.fileName}
            time={copy.fileTime}
            body={copy.fileBody}
            bodyPadBottom={8}
            ellipsisSrc={ellipsisSrc}
            ellipsisLabel={copy.more}
            textStyle={textStyle}
          >
            <AttachmentCard
              thumb={{ kind: 'rawImage', src: assetUrl(MN_ASSETS.iconPdf) }}
              title={copy.fileCardTitle}
              kind={copy.fileCardKind}
              textStyle={textStyle}
            />
          </ActivityRow>
        ) : null}

        {/* Row 4: Connected on Muse */}
        {copy.connectedName.trim() !== '' ? (
          <ActivityRow
            id="activity-connected"
            avatar={humanActivityAvatar(copy.avatarMode, copy.connectedName, MN_ASSETS.userJosh, project, assetUrl)}
            name={copy.connectedName}
            time={copy.connectedTime}
            body={copy.connectedBody}
            ellipsisSrc={ellipsisSrc}
            ellipsisLabel={copy.more}
            textStyle={textStyle}
          />
        ) : null}

        {/* Row 5: Muse update */}
        {copy.jollyName.trim() !== '' ? (
          <ActivityRow
            id="activity-jolly"
            avatar={{
              kind: 'image',
              src: museAvatars.activityJolly.src,
              crop: museAvatars.activityJolly.crop,
              border: true,
              source: museAvatars.activityJolly.fromProject ? 'project' : 'figma',
            }}
            name={copy.jollyName}
            nameEmphasized
            time={copy.jollyTime}
            body={copy.jollyBody}
            ellipsisSrc={ellipsisSrc}
            ellipsisLabel={copy.more}
            textStyle={textStyle}
          />
        ) : null}
      </div>

      <FloatingTabBar assetUrl={assetUrl} />
      <TopNavBar copy={copy} avatar={headerAvatar} assetUrl={assetUrl} textStyle={textStyle} />

      {props.showPlaceholderLabel && props.placeholderReason ? (
        <div
          data-space-placeholder=""
          lang="en"
          style={{
            position: 'absolute',
            left: 24,
            right: 24,
            bottom: 34,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              padding: '4px 10px',
              borderRadius: 9999,
              background: SPACE_COLORS.placeholderFill,
              color: SPACE_COLORS.placeholderText,
              ...TYPE_PLACEHOLDER,
              letterSpacing: 0.2,
              textAlign: 'center',
            }}
          >
            {`PLACEHOLDER — ${props.placeholderReason}`}
          </div>
        </div>
      ) : null}
    </div>
  );
}
