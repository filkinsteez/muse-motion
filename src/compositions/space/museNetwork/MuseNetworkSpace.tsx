import type { CSSProperties, JSX, ReactNode } from 'react';
import { EASINGS } from '../../../engine/easing';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { getAsset } from '../../../engine/timeline';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { AVATAR_CROPS, type AvatarCrop } from '../../thread/museChat/tokens';
import { ReadyImage } from '../../thread/ReadyImage';
import { lerp } from '../familyHub/timeline';
import { enterStyle, phase, springPop } from '../motion';
import { COLORS as SPACE_COLORS, TYPE_PLACEHOLDER } from '../tokens';
import { museNetworkCopy, type MuseNetworkCopy } from './copy';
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
  MN_NAV,
  MN_SCREEN,
  MN_TAB_BAR,
  MN_TYPE,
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

function resolveHeaderAvatar(project: Project, assetUrl: AssetUrl): ResolvedAvatar {
  const own = project.participants.find((p) => p.isOwnMuse);
  const asset = getAsset(project, own?.avatar);
  if (asset?.path) {
    return {
      src: assetUrl(asset.path),
      crop: AVATAR_CROPS[asset.path],
      fromProject: true,
    };
  }
  return {
    src: assetUrl(MN_ASSETS.museJolly),
    crop: undefined,
    fromProject: false,
  };
}

const easeOut = EASINGS.easeOutCubic;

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
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
              ...(avatar.crop
                ? {
                    transformOrigin: `${avatar.crop.x * 100}% ${avatar.crop.y * 100}%`,
                    transform: `translate(${(0.5 - avatar.crop.x) * 100}%, ${(0.5 - avatar.crop.y) * 100}%) scale(${avatar.crop.zoom})`,
                  }
                : null),
            }}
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
  userSrc: string;
  museSrc: string;
  t: number;
  textStyle: CSSProperties;
}): JSX.Element {
  const { id, name, userSrc, museSrc, t, textStyle } = props;
  const museAlpha = phase(t, 0, 0.5, easeOut);
  const musePop = springPop(phase(t, 0, 1, (x) => x));
  const userAngle = lerp(0, MN_CONNECTIONS.userTiltDeg, phase(t, 0, 0.85, easeOut));
  const museAngle = lerp(-4, MN_CONNECTIONS.museTiltDeg, phase(t, 0.05, 1, easeOut));
  const museScale = t >= 1 ? 1 : lerp(0.62, 1, musePop);
  const museShiftY = t >= 1 ? 0 : lerp(5, 0, phase(t, 0, 0.85, easeOut));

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
          <div style={{ flex: 'none', transform: `rotate(${userAngle}deg)` }}>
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
                src={userSrc}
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
          </div>
        </div>

        {t > 0 ? (
          <div
            data-mn={`${id}-muse`}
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
                <ReadyImage
                  src={museSrc}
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
  avatarSrc: string;
  avatarBorder?: boolean;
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
  const { textStyle } = props;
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
      <div
        style={{
          position: 'relative',
          width: MN_ACTIVITY.avatarSize,
          height: MN_ACTIVITY.avatarSize,
          boxSizing: 'border-box',
          borderRadius: 44,
          border: props.avatarBorder ? `1px solid ${MN_COLORS.mediaStroke}` : undefined,
          background: MN_COLORS.surfaceSecondary,
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <ReadyImage
          src={props.avatarSrc}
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
  thumbSrc: string;
  title: string;
  kind: string;
  textStyle: CSSProperties;
}): JSX.Element {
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
      <div
        style={{
          position: 'relative',
          width: MN_ACTIVITY.attachmentThumbSize,
          height: MN_ACTIVITY.attachmentThumbSize,
          flexShrink: 0,
        }}
      >
        <ReadyImage
          src={props.thumbSrc}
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
  const ellipsisSrc = assetUrl(MN_ASSETS.ellipsis);
  const requestEnter = phase(p.activity, 0, 1, easeOut);

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="muse-network"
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
        </div>

        {/* Connections row: + Connect + 3 tilted paired human+Muse connection bubbles */}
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

          <ConnectionPair
            id="pair-1"
            name={copy.connection1}
            userSrc={assetUrl(MN_ASSETS.userNicole)}
            museSrc={assetUrl(MN_ASSETS.museNicole)}
            t={p.pair1}
            textStyle={textStyle}
          />
          <ConnectionPair
            id="pair-2"
            name={copy.connection2}
            userSrc={assetUrl(MN_ASSETS.userKatie)}
            museSrc={assetUrl(MN_ASSETS.museKatie)}
            t={p.pair2}
            textStyle={textStyle}
          />
          <ConnectionPair
            id="pair-3"
            name={copy.connection3}
            userSrc={assetUrl(MN_ASSETS.userJosh)}
            museSrc={assetUrl(MN_ASSETS.museJolly)}
            t={p.pair3}
            textStyle={textStyle}
          />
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

        {/* Row 1: Susan Davis connection request (gently settles in after paired Muses land) */}
        <ActivityRow
          id="activity-request"
          avatarSrc={assetUrl(MN_ASSETS.userSusan)}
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

        {/* Row 2: Sara Murray shared space */}
        <ActivityRow
          id="activity-space"
          avatarSrc={assetUrl(MN_ASSETS.userSara)}
          name={copy.spaceName}
          time={copy.spaceTime}
          body={copy.spaceBody}
          bodyPadBottom={8}
          ellipsisSrc={ellipsisSrc}
          ellipsisLabel={copy.more}
          textStyle={textStyle}
        >
          <AttachmentCard
            thumbSrc={assetUrl(MN_ASSETS.spaceGarden)}
            title={copy.spaceCardTitle}
            kind={copy.spaceCardKind}
            textStyle={textStyle}
          />
        </ActivityRow>

        {/* Row 3: Coach Josh shared PDF */}
        <ActivityRow
          id="activity-file"
          avatarSrc={assetUrl(MN_ASSETS.userJosh)}
          name={copy.fileName}
          time={copy.fileTime}
          body={copy.fileBody}
          bodyPadBottom={8}
          ellipsisSrc={ellipsisSrc}
          ellipsisLabel={copy.more}
          textStyle={textStyle}
        >
          <AttachmentCard
            thumbSrc={assetUrl(MN_ASSETS.iconPdf)}
            title={copy.fileCardTitle}
            kind={copy.fileCardKind}
            textStyle={textStyle}
          />
        </ActivityRow>

        {/* Row 4: Coach Josh connected */}
        <ActivityRow
          id="activity-connected"
          avatarSrc={assetUrl(MN_ASSETS.userJosh)}
          name={copy.connectedName}
          time={copy.connectedTime}
          body={copy.connectedBody}
          ellipsisSrc={ellipsisSrc}
          ellipsisLabel={copy.more}
          textStyle={textStyle}
        />

        {/* Row 5: Jolly update */}
        <ActivityRow
          id="activity-jolly"
          avatarSrc={assetUrl(MN_ASSETS.jollyActivity)}
          avatarBorder
          name={copy.jollyName}
          nameEmphasized
          time={copy.jollyTime}
          body={copy.jollyBody}
          ellipsisSrc={ellipsisSrc}
          ellipsisLabel={copy.more}
          textStyle={textStyle}
        />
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
