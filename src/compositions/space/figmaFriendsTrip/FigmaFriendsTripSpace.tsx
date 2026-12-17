import { screenText } from '../../../engine/videoCopy';
import type { CSSProperties, JSX } from 'react';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import type { AssetUrl } from '../familyHub/parts';
import { lerp } from '../familyHub/timeline';
import {
  FIGMA_MOCK_ASSETS,
  FIGMA_SCREEN,
  FigmaHomeIndicator,
  FigmaPlaceholderPill,
  FigmaSpaceNavBar,
  easeOutCubic,
  riseStyle,
} from '../figmaShared';
import { springPop } from '../motion';
import { spaceString } from '../strings';
import { figmaFriendsStaticProgress, figmaFriendsTripProgress } from './timeline';

export interface FigmaFriendsTripSpaceProps {
  frame: Frame;
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string;
  animate?: boolean;
  /** When false (e.g. Beat 1 intro hero), finishes cleanly on Figma 161:1410 without showing "3 invitations sent". */
  showInvitations?: boolean;
  placeholderReason?: string;
}

const INK = '#1a2947';
const INK_SUB = '#394863';
const TILE_BG = '#e6f7ff';

function DayTile(props: {
  id: string;
  eyebrow: string;
  title: string;
  sub: string;
  t: number;
  textStyle: CSSProperties;
}): JSX.Element {
  return (
    <div
      data-friends={props.id}
      style={{
        height: 111,
        borderRadius: 14,
        background: TILE_BG,
        padding: '14px 12px 12px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        ...riseStyle(props.t, 14, 0.96),
      }}
    >
      <p
        style={{
          margin: 0,
          fontSize: 12.5,
          lineHeight: '15px',
          fontWeight: 600,
          letterSpacing: '0.01em',
          color: '#2b3e5e',
          whiteSpace: 'nowrap',
          ...props.textStyle,
        }}
      >
        {props.eyebrow}
      </p>
      <p
        style={{
          margin: '7px 0 0',
          fontSize: 15.5,
          lineHeight: '19px',
          fontWeight: 600,
          color: INK,
          whiteSpace: 'pre-line',
          ...props.textStyle,
        }}
      >
        {props.title}
      </p>
      <p
        style={{
          margin: '8px 0 0',
          fontSize: 11.2,
          lineHeight: '14px',
          fontWeight: 400,
          color: '#394c6b',
          whiteSpace: 'nowrap',
          ...props.textStyle,
        }}
      >
        {props.sub}
      </p>
    </div>
  );
}

function CollaboratorAvatar(props: { index: 0 | 1 | 2; src: string; t: number }): JSX.Element {
  const op = easeOutCubic(Math.min(1, props.t * 1.4));
  const sc = props.t < 1 ? lerp(0.72, 1, springPop(props.t)) : 1;
  return (
    <div
      data-friends={`invite-avatar-${props.index + 1}`}
      style={{
        position: 'relative',
        width: 28,
        height: 28,
        borderRadius: 9999,
        overflow: 'hidden',
        flexShrink: 0,
        opacity: props.t <= 0 ? 0 : op,
        transform: props.t < 1 ? `scale(${sc.toFixed(4)})` : undefined,
      }}
    >
      <ReadyImage
        src={props.src}
        style={{
          position: 'absolute',
          left: -props.index * 36,
          top: 0,
          width: 100,
          height: 28,
          maxWidth: 'none',
          display: 'block',
        }}
      />
    </div>
  );
}

// Pixel-faithful motion-design React Space for Figma 161:1410 -> 161:4633 ("Girls' Mountain Weekend").
export function FigmaFriendsTripSpace(props: FigmaFriendsTripSpaceProps): JSX.Element {
  const { locale, assetUrl, project, beatId } = props;
  const showInvitations = props.showInvitations !== false;
  const p =
    props.animate === false
      ? figmaFriendsStaticProgress(showInvitations)
      : figmaFriendsTripProgress(props.frame, props.fps, showInvitations);
  const textStyle = localeTextStyle(locale);
  const copy = (source: string) => screenText(locale, source);
  const navLabels = {
    menu: spaceString(project, locale, beatId, 'menu'),
    more: spaceString(project, locale, beatId, 'more'),
    avatar: spaceString(project, locale, beatId, 'avatar'),
  };

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="figma-friends-trip"
      style={{
        position: 'relative',
        width: FIGMA_SCREEN.width,
        height: FIGMA_SCREEN.height,
        overflow: 'hidden',
        borderRadius: FIGMA_SCREEN.radius,
        background: FIGMA_SCREEN.background,
        color: INK,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      <FigmaSpaceNavBar assetUrl={assetUrl} reveal={p.navTitle} labels={navLabels} />

      {/* Explicit fixed 738px content region: zero mid-animation height reflow */}
      <div
        style={{
          position: 'relative',
          marginTop: FIGMA_SCREEN.navHeight,
          width: FIGMA_SCREEN.width,
          height: FIGMA_SCREEN.contentHeight,
          boxSizing: 'border-box',
          padding: '3px 20px 0',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          overflow: 'hidden',
        }}
      >
        {/* Title & location subtitle */}
        <div data-friends="header" style={{ width: '100%', ...riseStyle(p.navTitle, 12, 1) }}>
          <h1
            style={{
              margin: 0,
              fontSize: 31,
              lineHeight: '35px',
              fontWeight: 600,
              letterSpacing: '-0.02em',
              color: INK,
              whiteSpace: 'pre-line',
              ...textStyle,
            }}
          >
            {copy('Girls’ Mountain\nWeekend')}
          </h1>
          <p
            style={{
              margin: '10px 0 0',
              fontSize: 13.5,
              lineHeight: '18px',
              fontWeight: 400,
              color: INK_SUB,
              whiteSpace: 'nowrap',
              ...textStyle,
            }}
          >
            {copy('Truckee, CA  ·  Jan 15–17')}
          </p>
        </div>

        {/* Pine Hollow Cabin hero photo card */}
        <div
          data-friends="cabin-card"
          style={{
            marginTop: 15,
            width: 353,
            height: 298,
            borderRadius: 20,
            overflow: 'hidden',
            background: '#ffffff',
            boxShadow: '0 2px 10px rgba(26, 41, 71, 0.04)',
            flexShrink: 0,
            ...riseStyle(p.cabinCard, 20, 0.96),
          }}
        >
          <ReadyImage
            src={assetUrl(FIGMA_MOCK_ASSETS.pineHollowCabin)}
            style={{
              width: 353,
              height: 228,
              display: 'block',
              objectFit: 'cover',
            }}
          />
          <div
            style={{
              height: 70,
              padding: '13px 16px 0',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              background: '#ffffff',
            }}
          >
            <p
              style={{
                margin: 0,
                fontSize: 19.5,
                lineHeight: '24px',
                fontWeight: 600,
                letterSpacing: '-0.015em',
                color: INK,
                whiteSpace: 'nowrap',
                ...textStyle,
              }}
            >
              {copy('Pine Hollow Cabin')}
            </p>
            <p
              style={{
                margin: 0,
                fontSize: 13.5,
                lineHeight: '18px',
                fontWeight: 400,
                color: '#45546e',
                whiteSpace: 'nowrap',
                ...textStyle,
              }}
            >
              {copy('2 nights · Your alpine base')}
            </p>
          </div>
        </div>

        {/* A little mountain time + 3-col cascading bento day cards */}
        <p
          data-friends="section-title"
          style={{
            margin: '18px 0 0',
            fontSize: 19.5,
            lineHeight: '24px',
            fontWeight: 600,
            letterSpacing: '-0.015em',
            color: INK,
            whiteSpace: 'nowrap',
            ...textStyle,
            ...riseStyle(p.sectionTitle, 10, 1),
          }}
        >
          {copy('A little mountain time')}
        </p>

        <div
          style={{
            marginTop: 10,
            width: 353,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <DayTile id="day1" eyebrow={copy('FRI 15')} title={copy('Drive up')} sub={copy('3 PM · Settle in')} t={p.day1} textStyle={textStyle} />
          <DayTile id="day2" eyebrow={copy('SAT 16')} title={copy('Hit the\nslopes')} sub={copy('9 AM · Ski lesson')} t={p.day2} textStyle={textStyle} />
          <DayTile id="day3" eyebrow={copy('SUN 17')} title={copy('Slow\nmorning')} sub={copy('Brunch · Home')} t={p.day3} textStyle={textStyle} />
        </div>

        {/* Packing list summary row */}
        <div
          data-friends="packing-list"
          style={{
            marginTop: 17,
            width: 353,
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            flexShrink: 0,
            ...riseStyle(p.packingList, 12, 1),
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: 15.5,
              lineHeight: '20px',
              fontWeight: 600,
              color: INK,
              whiteSpace: 'nowrap',
              ...textStyle,
            }}
          >
            {copy('Packing list')}
          </p>
          <p
            style={{
              margin: 0,
              fontSize: 13.5,
              lineHeight: '20px',
              fontWeight: 400,
              color: INK_SUB,
              whiteSpace: 'nowrap',
              ...textStyle,
            }}
          >
            {copy('Goggles · Ski gloves')}
          </p>
        </div>

        {/* Permanent 80px slot for the "3 invitations sent" banner (animates smoothly in on Beat 3, invisible on Beat 1) */}
        <div
          data-friends="invitations-banner"
          style={{
            marginTop: 21,
            width: 353,
            height: 80,
            borderRadius: 14,
            background: TILE_BG,
            padding: '0 14px 0 12px',
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexShrink: 0,
            ...riseStyle(p.invitationsBanner, 16, 0.97),
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: 100, flexShrink: 0 }}>
            <CollaboratorAvatar index={0} src={assetUrl(FIGMA_MOCK_ASSETS.inviteAvatars)} t={p.avatar1} />
            <CollaboratorAvatar index={1} src={assetUrl(FIGMA_MOCK_ASSETS.inviteAvatars)} t={p.avatar2} />
            <CollaboratorAvatar index={2} src={assetUrl(FIGMA_MOCK_ASSETS.inviteAvatars)} t={p.avatar3} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <p
              style={{
                margin: 0,
                fontSize: 15,
                lineHeight: '19px',
                fontWeight: 600,
                color: INK,
                whiteSpace: 'nowrap',
                ...textStyle,
              }}
            >
              {copy('3 invitations sent')}
            </p>
            <p
              style={{
                margin: 0,
                fontSize: 12.2,
                lineHeight: '15px',
                fontWeight: 400,
                color: '#394c6b',
                whiteSpace: 'nowrap',
                ...textStyle,
              }}
            >
              {copy('Nicole, Katie & Sara')}
            </p>
            <p
              style={{
                margin: 0,
                fontSize: 12.2,
                lineHeight: '15px',
                fontWeight: 400,
                color: '#394c6b',
                whiteSpace: 'nowrap',
                ...textStyle,
              }}
            >
              {copy('Awaiting acceptance')}
            </p>
          </div>
        </div>
      </div>

      <FigmaHomeIndicator />
      <FigmaPlaceholderPill show={props.showPlaceholderLabel} reason={props.placeholderReason} />
    </div>
  );
}
