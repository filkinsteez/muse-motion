import type { CSSProperties, JSX } from 'react';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import type { AssetUrl } from '../familyHub/parts';
import { riseStyle } from '../figmaShared';
import {
  MOTION_MOCK,
  MOTION_MOCK_ICONS,
  MockText,
  MotionMockNavBar,
  MotionMockScreen,
  MotionMockStatusBar,
  MotionMockTabBar,
  SF_PRO_HEAVY,
  SF_PRO_HEAVY_STACK,
  SF_PRO_STACK,
  type MotionMockNavTheme,
  type MotionMockTabTheme,
} from '../figmaMotionMock';
import { DrawnCheck, phase, type CheckIcon } from '../motion';
import { spaceString, spaceText } from '../strings';
import {
  FIGMA_MARATHON_STATIC_PROGRESS,
  figmaMarathonTrainingProgress,
  type FigmaMarathonProgress,
  type FigmaMarathonStep,
} from './timeline';

export interface FigmaMarathonTrainingSpaceProps {
  frame: Frame;
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string;
  animate?: boolean;
  placeholderReason?: string;
}

const ICONS = 'assets/figma/space/mocks/parts/icons';

export const FIGMA_MARATHON_ASSETS = {
  arrowRight: `${ICONS}/arrow-right-lime.svg`,
  trophy: `${ICONS}/trophy-lime.svg`,
} as const;

const LIME = '#bff748';
const BLACK = '#000000';
const SCREEN = '#050505';
const CARD = '#1f1f20';
const WHITE_SECONDARY = '#ffffffc2';

// Figma 173:5471 "Logged check" (the 12px checkbox check scaled to 13px), drawn along its centerline.
const LOGGED_CHECK: CheckIcon = {
  box: 13,
  d: 'M10.6696 2.115C10.8478 1.87479 11.1868 1.82463 11.4271 2.00286C11.6671 2.18116 11.7174 2.52018 11.5392 2.76035L5.31004 11.1562C5.21189 11.2884 5.05882 11.3688 4.89427 11.3746C4.7297 11.3804 4.57144 11.3108 4.46422 11.1858L1.21422 7.39413C1.01955 7.16703 1.04587 6.82553 1.27293 6.63083C1.50007 6.43619 1.84157 6.46243 2.03624 6.68954L4.84455 9.96599L10.6696 2.115Z',
  fill: BLACK,
  centerline: 'M1.625 7.042L4.875 10.671L11.05 2.383',
  cover: 2.817,
};

const NAV_THEME: MotionMockNavTheme = {
  fill: '#acdf40',
  stroke: '#86b12fb3',
  leadingIcon: MOTION_MOCK_ICONS.chevronLeft,
  trailingIcon: MOTION_MOCK_ICONS.ellipsis,
};

const TAB_THEME: MotionMockTabTheme = {
  fill: '#262624',
  stroke: '#393936',
  selectedFill: '#121211',
  icons: [
    `${ICONS}/tab-speech-bubble-white.svg`,
    `${ICONS}/tab-documents-white.svg`,
    `${ICONS}/tab-lightbulb-white.svg`,
    `${ICONS}/tab-square-check-white.svg`,
    `${ICONS}/tab-users-white.svg`,
  ],
  selected: 0,
};

const SF_BOLD = { fontFamily: SF_PRO_STACK, fontWeight: 700 } as const;

interface Runner {
  id: 'sara' | 'ben' | 'lauren';
  card: FigmaMarathonStep;
  pill: FigmaMarathonStep;
  name: string;
  miles: string;
  streak: string;
  /** Today's logged run; undefined renders the inverted "Not logged yet" pill on the lime "you" card. */
  logged?: string;
}

const RUNNERS: readonly Runner[] = [
  { id: 'sara', card: 'cardSara', pill: 'pillSara', name: 'Sara', miles: '18.4', streak: '4/60 runs · 3-day streak', logged: 'Logged today · 4.2 mi' },
  { id: 'ben', card: 'cardBen', pill: 'pillBen', name: 'Ben', miles: '16.1', streak: '4/60 runs · 2-day streak', logged: 'Logged today · 4 mi' },
  { id: 'lauren', card: 'cardLauren', pill: 'pillLauren', name: 'Lauren (you)', miles: '14.8', streak: '3/60 runs · 2-day streak' },
];

function RunPill(props: { runner: Runner; t: number; textStyle: CSSProperties }): JSX.Element {
  const { runner, t, textStyle } = props;
  const logged = runner.logged !== undefined;
  return (
    <div
      data-marathon={`${runner.id}-pill`}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: '4px 12px',
        borderRadius: 9999,
        background: logged ? LIME : BLACK,
        flexShrink: 0,
        ...riseStyle(t, 6, 0.96),
      }}
    >
      {logged ? (
        <div style={{ width: 13, height: 13, flexShrink: 0 }}>
          <DrawnCheck icon={LOGGED_CHECK} size={13} t={phase(t, 0.35, 1)} />
        </div>
      ) : null}
      <MockText style={{ fontSize: 15, lineHeight: '20px', fontWeight: 600, color: logged ? BLACK : LIME }} textStyle={textStyle}>
        {runner.logged ?? 'Not logged yet'}
      </MockText>
    </div>
  );
}

function RunnerCard(props: { runner: Runner; p: FigmaMarathonProgress; textStyle: CSSProperties }): JSX.Element {
  const { runner, textStyle } = props;
  const you = runner.logged === undefined;
  const ink = you ? BLACK : '#ffffff';
  return (
    <div
      data-marathon={`${runner.id}-card`}
      style={{
        width: '100%',
        height: 130,
        padding: '12px 16px 14px',
        boxSizing: 'border-box',
        borderRadius: 20,
        background: you ? LIME : CARD,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        flexShrink: 0,
        ...riseStyle(props.p[runner.card], 16, 0.97),
      }}
    >
      <div style={{ width: '100%', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', color: ink }}>
        <MockText style={{ ...SF_BOLD, fontSize: 22, lineHeight: '28px', letterSpacing: -0.65 }} textStyle={textStyle}>
          {runner.name}
        </MockText>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, flexShrink: 0 }}>
          <MockText style={{ ...SF_BOLD, fontSize: 34, lineHeight: '37px', letterSpacing: -1.1 }} textStyle={textStyle}>
            {runner.miles}
          </MockText>
          <MockText style={{ fontSize: 15, lineHeight: '20px', fontWeight: 600 }} textStyle={textStyle}>
            {'mi'}
          </MockText>
        </div>
      </div>
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          color: you ? '#3d511e' : WHITE_SECONDARY,
        }}
      >
        <MockText style={{ fontSize: 13, lineHeight: '18px', fontWeight: 400 }} textStyle={textStyle}>
          {runner.streak}
        </MockText>
        <MockText style={{ fontSize: 11, lineHeight: '13px', fontWeight: 500, letterSpacing: 1 }} textStyle={textStyle}>
          {'TOTAL MILES'}
        </MockText>
      </div>
      <RunPill runner={runner} t={props.p[runner.pill]} textStyle={textStyle} />
    </div>
  );
}

// Pixel-faithful motion-design React Space for Figma 173:5001 ("Marathon Training").
export function FigmaMarathonTrainingSpace(props: FigmaMarathonTrainingSpaceProps): JSX.Element {
  const { locale, assetUrl, project, beatId } = props;
  const p = props.animate === false ? FIGMA_MARATHON_STATIC_PROGRESS : figmaMarathonTrainingProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  const navLabels = {
    leading: spaceText(project, locale, beatId, 'back', 'Back'),
    trailing: spaceString(project, locale, beatId, 'more'),
  };

  return (
    <MotionMockScreen
      screenId="figma-marathon-training"
      locale={locale}
      background={SCREEN}
      ink="#ffffff"
      showPlaceholderLabel={props.showPlaceholderLabel}
      placeholderReason={props.placeholderReason}
    >
      {/* One lime block behind both Figma frames, so the fitted scale cannot open a hairline seam between them. */}
      <div style={{ width: MOTION_MOCK.width, flexShrink: 0, background: LIME }}>
        <div style={{ position: 'relative', width: MOTION_MOCK.width, height: 114 }}>
          <MotionMockNavBar assetUrl={assetUrl} reveal={p.navTitle} theme={NAV_THEME} labels={navLabels} />
          <MotionMockStatusBar assetUrl={assetUrl} time="11:42" indicator="focus" batteryLevel="70" />
        </div>

        <div
          data-marathon="race-countdown"
          style={{
            width: MOTION_MOCK.width,
            height: 155,
            padding: '9px 20px 0',
            boxSizing: 'border-box',
            color: BLACK,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
            {/* The static Display Heavy face sets ~1px higher than Figma's variable SF Pro: a paint-only offset. */}
            <MockText
              style={{
                position: 'relative',
                top: 1,
                fontFamily: SF_PRO_HEAVY_STACK,
                fontWeight: SF_PRO_HEAVY,
                fontSize: 32,
                lineHeight: '35px',
                letterSpacing: -0.8,
                ...riseStyle(p.navTitle, 12, 1),
              }}
              textStyle={textStyle}
            >
              {'Marathon Training'}
            </MockText>
            <MockText style={{ ...SF_BOLD, fontSize: 23, lineHeight: '28px', letterSpacing: -0.5, ...riseStyle(p.countdown, 10, 1) }} textStyle={textStyle}>
              {'81 days to race day'}
            </MockText>
            <MockText
              style={{ fontSize: 11, lineHeight: '13px', fontWeight: 500, letterSpacing: 1.35, color: '#35471b', ...riseStyle(p.raceDate, 8, 1) }}
              textStyle={textStyle}
            >
              {'SUN, MAR 7, 2027'}
            </MockText>
          </div>
          <div
            data-marathon="log-run"
            style={{
              width: 174,
              height: 40,
              padding: '8px 12px',
              boxSizing: 'border-box',
              borderRadius: 9999,
              background: BLACK,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              flexShrink: 0,
              ...riseStyle(p.logRun, 10, 0.97),
            }}
          >
            <MockText style={{ fontSize: 15, lineHeight: '20px', fontWeight: 500, color: LIME }} textStyle={textStyle}>
              {'Log today’s run'}
            </MockText>
            <ReadyImage src={assetUrl(FIGMA_MARATHON_ASSETS.arrowRight)} style={{ width: 18, height: 18, display: 'block' }} />
          </div>
        </div>
      </div>

      <div
        style={{
          width: MOTION_MOCK.width,
          height: 519,
          padding: '16px 20px 0',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 14,
          flexShrink: 0,
        }}
      >
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
          <div data-marathon="leaderboard-title" style={{ display: 'flex', alignItems: 'center', gap: 10, ...riseStyle(p.leaderboardTitle, 10, 1) }}>
            <ReadyImage src={assetUrl(FIGMA_MARATHON_ASSETS.trophy)} style={{ width: 22, height: 22, display: 'block' }} />
            <MockText style={{ fontSize: 24, lineHeight: '28px', fontWeight: 600, color: '#ffffff' }} textStyle={textStyle}>
              {'Leaderboard'}
            </MockText>
          </div>
          <MockText style={{ fontSize: 13, lineHeight: '18px', fontWeight: 400, color: WHITE_SECONDARY, ...riseStyle(p.rankedBy, 8, 1) }} textStyle={textStyle}>
            {'Ranked by total miles.'}
          </MockText>
        </div>
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
          {RUNNERS.map((runner) => (
            <RunnerCard key={runner.id} runner={runner} p={p} textStyle={textStyle} />
          ))}
        </div>
      </div>

      <MotionMockTabBar assetUrl={assetUrl} theme={TAB_THEME} />
    </MotionMockScreen>
  );
}
