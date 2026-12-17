import { screenText } from '../../../engine/videoCopy';
import type { CSSProperties, JSX } from 'react';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import type { AssetUrl } from '../familyHub/parts';
import { riseStyle } from '../figmaShared';
import {
  MONO_STACK,
  MOTION_MOCK,
  MOTION_MOCK_ICONS,
  MockText,
  MotionMockNavBar,
  MotionMockScreen,
  MotionMockStatusBar,
  MotionMockTabBar,
  NEWSREADER_STACK,
  useNewsreaderFont,
  type MotionMockNavTheme,
  type MotionMockTabTheme,
} from '../figmaMotionMock';
import { useSpaceCopy, spaceString } from '../strings';
import { REVENUE_VIEWBOX, revenueAreaPath, revenueLinePath } from './revenueSeries';
import { FIGMA_CAMPAIGN_STATIC_PROGRESS, figmaQ4CampaignProgress, type FigmaCampaignProgress } from './timeline';

export interface FigmaQ4CampaignSpaceProps {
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

const PARTS = 'assets/figma/space/mocks/parts';
const ICONS = `${PARTS}/icons`;

export const FIGMA_CAMPAIGN_ASSETS = {
  upLime: `${ICONS}/change-up-lime.svg`,
  upPeach: `${ICONS}/change-up-peach.svg`,
  downLime: `${ICONS}/change-down-lime.svg`,
} as const;

const SCREEN = '#f7f3e9';
const PINE = '#172a20';
const CARD = '#152b20';
const CELL = '#152720';
const RULE = '#f3f7eb26';
const SAGE = '#bfcebf';
const LIME = '#c9ed6d';
const RANGE_INACTIVE = '#52614d';

const NAV_THEME: MotionMockNavTheme = {
  fill: '#fbf9f0',
  stroke: '#0000001a',
  leadingIcon: MOTION_MOCK_ICONS.naviconPine,
  trailingIcon: MOTION_MOCK_ICONS.ellipsisPine,
};

const TAB_THEME: MotionMockTabTheme = {
  fill: '#faf8ef',
  stroke: '#d8d3c2',
  selectedFill: '#e5e3d5',
  icons: [
    `${ICONS}/tab-speech-bubble-pine.svg`,
    `${ICONS}/tab-campaign-results-pine.svg`,
    `${ICONS}/tab-document-stack-pine.svg`,
    `${ICONS}/tab-grid-shapes-pine.svg`,
    `${ICONS}/tab-lightbulb-pine.svg`,
  ],
  selected: 1,
};

const RANGE_TABS = ['7 days', '14 days', '30 days'] as const;
const RANGE_TAB_WIDTH = 120;

const CHART_GRID = [
  { top: 9, label: '$1.2k', left: 11 },
  { top: 40, label: '$900', left: 11 },
  { top: 71, label: '$600', left: 11 },
  { top: 102, label: '$300', left: 11 },
  { top: 133, label: '$0', left: 25 },
] as const;

const CHART_DATES = [
  { label: '11/17', left: 32.5 },
  { label: '11/23', left: 94.549 },
  { label: '11/29', left: 158.098 },
  { label: '12/5', left: 223.84 },
  { label: '12/16', left: 338 },
] as const;

// The series SVG overhangs its 307px box by 0.37% each side so the round caps are not clipped.
const SERIES = { left: 45, top: 9, width: 307, height: 124, overhang: 307 * 0.0037 } as const;

const CAPTION_2 = { fontSize: 11, lineHeight: '13px', fontWeight: 500 } as const;

function ChangePill(props: { icon: string; value: string; fill: string; ink: string; assetUrl: AssetUrl; textStyle: CSSProperties }): JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '2px 7px', borderRadius: 9999, background: props.fill, flexShrink: 0 }}>
      <ReadyImage src={props.assetUrl(props.icon)} style={{ width: 12, height: 12, display: 'block' }} />
      <MockText style={{ fontSize: 12, lineHeight: '16px', fontWeight: 500, color: props.ink }} textStyle={props.textStyle}>
        {props.value}
      </MockText>
    </div>
  );
}

interface Metric {
  id: 'roas' | 'ad-spend' | 'orders' | 'cost-per-order';
  label: string;
  value: string;
  change: string;
  icon: string;
  fill: string;
  ink: string;
}

const METRICS: readonly [Metric, Metric, Metric, Metric] = [
  { id: 'roas', label: 'RETURN ON AD SPEND', value: '5.10x', change: '8.2%', icon: FIGMA_CAMPAIGN_ASSETS.upLime, fill: '#344c2e', ink: LIME },
  { id: 'ad-spend', label: 'AD SPEND', value: '$4,545', change: '13.7%', icon: FIGMA_CAMPAIGN_ASSETS.upPeach, fill: '#44372a', ink: '#ffac87' },
  { id: 'orders', label: 'ORDERS', value: '337', change: '22.3%', icon: FIGMA_CAMPAIGN_ASSETS.upLime, fill: '#344c2e', ink: LIME },
  {
    id: 'cost-per-order',
    label: 'COST PER ORDER',
    value: '$13.49',
    change: '7.1%',
    icon: FIGMA_CAMPAIGN_ASSETS.downLime,
    fill: '#344c2e',
    ink: LIME,
  },
];

function MetricCell(props: { metric: Metric; t: number; assetUrl: AssetUrl; textStyle: CSSProperties }): JSX.Element {
  const { metric, textStyle } = props;
  return (
    <div
      data-campaign={metric.id}
      style={{
        flex: '1 0 0',
        minWidth: 1,
        height: '100%',
        padding: '9px 12px 9px 16px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'center',
        gap: 3,
        ...riseStyle(props.t, 8, 1),
      }}
    >
      <MockText style={{ fontFamily: MONO_STACK, fontSize: 10, lineHeight: '14px', fontWeight: 400, letterSpacing: 0.9, color: SAGE }} textStyle={textStyle}>
        {metric.label}
      </MockText>
      <MockText
        style={{ fontFamily: NEWSREADER_STACK, fontSize: 26, lineHeight: '30px', fontWeight: 600, letterSpacing: -0.4, color: '#ffffff' }}
        textStyle={textStyle}
      >
        {metric.value}
      </MockText>
      <ChangePill icon={metric.icon} value={metric.change} fill={metric.fill} ink={metric.ink} assetUrl={props.assetUrl} textStyle={textStyle} />
    </div>
  );
}

function MetricRow(props: { metrics: readonly [Metric, Metric]; height: number; t: readonly [number, number]; assetUrl: AssetUrl; textStyle: CSSProperties }): JSX.Element {
  return (
    <div style={{ width: '100%', height: props.height, background: CELL, display: 'flex', alignItems: 'flex-start', flexShrink: 0 }}>
      <MetricCell metric={props.metrics[0]} t={props.t[0]} assetUrl={props.assetUrl} textStyle={props.textStyle} />
      <div aria-hidden style={{ width: 1, height: '100%', background: RULE, flexShrink: 0 }} />
      <MetricCell metric={props.metrics[1]} t={props.t[1]} assetUrl={props.assetUrl} textStyle={props.textStyle} />
    </div>
  );
}

function RangeLabels(props: { color: string; textStyle: CSSProperties }): JSX.Element {
  return (
    <>
      {RANGE_TABS.map((label) => (
        <div
          key={label}
          style={{
            position: 'relative',
            width: RANGE_TAB_WIDTH,
            height: 36,
            padding: '8px 16px',
            boxSizing: 'border-box',
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MockText style={{ flex: '1 0 0', textAlign: 'center', fontSize: 15, lineHeight: '20px', fontWeight: 600, color: props.color }} textStyle={props.textStyle}>
            {label}
          </MockText>
        </div>
      ))}
    </>
  );
}

// 7 days -> 30 days: the dark thumb glides two tabs right carrying a lime copy of the labels, counter-shifted so
// the text never moves and turns lime exactly under the thumb's edge.
function RangeControl(props: { enter: number; slide: number; textStyle: CSSProperties }): JSX.Element {
  const thumbX = 2 * RANGE_TAB_WIDTH * props.slide;
  return (
    <div
      data-campaign="range"
      style={{
        width: MOTION_MOCK.width,
        height: 62,
        padding: '6px 16px 8px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        flexShrink: 0,
        ...riseStyle(props.enter, 10, 1),
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          padding: 4,
          boxSizing: 'border-box',
          borderRadius: 14,
          border: '1px solid #d9d5c1',
          background: '#efeee1',
          display: 'flex',
          alignItems: 'flex-start',
          overflow: 'hidden',
        }}
      >
        <RangeLabels color={RANGE_INACTIVE} textStyle={props.textStyle} />
        <div
          aria-hidden
          data-campaign="range-thumb"
          style={{
            position: 'absolute',
            left: 4,
            top: 4,
            width: RANGE_TAB_WIDTH,
            height: 36,
            borderRadius: 10,
            background: CARD,
            overflow: 'hidden',
            transform: thumbX > 0 ? `translateX(${thumbX.toFixed(3)}px)` : undefined,
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              display: 'flex',
              transform: thumbX > 0 ? `translateX(${(-thumbX).toFixed(3)}px)` : undefined,
            }}
          >
            <RangeLabels color={LIME} textStyle={props.textStyle} />
          </div>
        </div>
      </div>
    </div>
  );
}

function RevenueChart(props: { axes: number; draw: number; textStyle: CSSProperties }): JSX.Element {
  const line = revenueLinePath(props.draw);
  const area = revenueAreaPath(props.draw);
  const copy = useSpaceCopy();
  const axisLabel: CSSProperties = { position: 'absolute', margin: 0, whiteSpace: 'nowrap', ...CAPTION_2, color: SAGE, ...props.textStyle };
  return (
    <div data-campaign="chart" style={{ position: 'relative', width: '100%', height: 167, flexShrink: 0 }}>
      <div style={{ position: 'absolute', inset: 0, ...riseStyle(props.axes, 4, 1) }}>
        {CHART_GRID.map((g) => (
          <div key={g.label}>
            <div aria-hidden style={{ position: 'absolute', left: SERIES.left, top: g.top, width: SERIES.width, height: 0.75, background: RULE }} />
            <p style={{ ...axisLabel, left: g.left, top: g.top - 6.5 }}>{copy(g.label)}</p>
          </div>
        ))}
        {CHART_DATES.map((d) => (
          <p key={d.label} style={{ ...axisLabel, left: d.left, top: 138 }}>
            {copy(d.label)}
          </p>
        ))}
      </div>
      {/* Keep the fill local to this element. Fragment-referenced SVG gradients can disappear between capture workers. */}
      {area ? (
        <div
          aria-hidden
          data-campaign="revenue-area"
          style={{
            position: 'absolute',
            left: SERIES.left - SERIES.overhang,
            top: SERIES.top,
            width: REVENUE_VIEWBOX.width,
            height: REVENUE_VIEWBOX.height,
            background: 'linear-gradient(to bottom, rgba(201, 237, 109, 0.22) 7.936px, rgba(201, 237, 109, 0.015) 100%)',
            clipPath: `path("${area}")`,
            transformOrigin: '0 0',
            transform: `scale(${(SERIES.width + 2 * SERIES.overhang) / REVENUE_VIEWBOX.width}, ${SERIES.height / REVENUE_VIEWBOX.height})`,
          }}
        />
      ) : null}
      <svg
        aria-hidden
        data-campaign="revenue-series"
        width={SERIES.width + 2 * SERIES.overhang}
        height={SERIES.height}
        viewBox={`0 0 ${REVENUE_VIEWBOX.width} ${REVENUE_VIEWBOX.height}`}
        preserveAspectRatio="none"
        style={{ position: 'absolute', left: SERIES.left - SERIES.overhang, top: SERIES.top, display: 'block', overflow: 'visible' }}
      >
        {line ? (
          <path
            data-campaign="revenue-line"
            d={line}
            fill="none"
            stroke={LIME}
            strokeWidth={2.3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
      </svg>
    </div>
  );
}

// Pixel-faithful motion-design React Space for Figma 173:5071 ("Q4 Campaign Performance").
export function FigmaQ4CampaignSpace(props: FigmaQ4CampaignSpaceProps): JSX.Element {
  const { locale, assetUrl, project, beatId } = props;
  useNewsreaderFont(assetUrl);
  const p: FigmaCampaignProgress = props.animate === false ? FIGMA_CAMPAIGN_STATIC_PROGRESS : figmaQ4CampaignProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  const labels = {
    leading: spaceString(project, locale, beatId, 'menu'),
    trailing: spaceString(project, locale, beatId, 'more'),
  };

  return (
    <MotionMockScreen
      screenId="figma-q4-campaign"
      locale={locale}
      background={SCREEN}
      ink={PINE}
      showPlaceholderLabel={props.showPlaceholderLabel}
      placeholderReason={props.placeholderReason}
    >
      <div style={{ position: 'relative', width: MOTION_MOCK.width, height: 114, flexShrink: 0 }}>
        <MotionMockNavBar assetUrl={assetUrl} reveal={p.navTitle} theme={NAV_THEME} labels={labels} />
        <MotionMockStatusBar assetUrl={assetUrl} time="8:41" indicator="silent" />
      </div>

      <div
        data-campaign="heading"
        style={{
          width: MOTION_MOCK.width,
          height: 77,
          padding: '9px 16px 0',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 4,
          flexShrink: 0,
          ...riseStyle(p.navTitle, 12, 1),
        }}
      >
        <MockText style={{ fontFamily: MONO_STACK, fontSize: 11, lineHeight: '16px', fontWeight: 400, letterSpacing: 1.55, color: '#51614f' }} textStyle={textStyle}>
          {'JUNIPER LANE HOME GOODS'}
        </MockText>
        <MockText style={{ fontFamily: NEWSREADER_STACK, fontSize: 32, lineHeight: '38px', fontWeight: 500, letterSpacing: -0.8, color: PINE }} textStyle={textStyle}>
          {'Q4 Campaign Performance'}
        </MockText>
      </div>

      <RangeControl enter={p.rangeControl} slide={p.rangeSlide} textStyle={textStyle} />

      <div style={{ width: MOTION_MOCK.width, height: 456, padding: '0 16px', boxSizing: 'border-box', flexShrink: 0 }}>
        <div
          data-campaign="revenue-card"
          style={{
            width: '100%',
            height: 456,
            borderRadius: 20,
            background: CARD,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            ...riseStyle(p.revenueCard, 18, 0.97),
          }}
        >
          <div
            data-campaign="revenue-header"
            style={{
              width: '100%',
              height: 92,
              padding: '15px 16px 0 17px',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 3,
              flexShrink: 0,
              ...riseStyle(p.revenueHeader, 8, 1),
            }}
          >
            <MockText style={{ fontFamily: MONO_STACK, fontSize: 11.5, lineHeight: '15.5px', fontWeight: 400, letterSpacing: 1.6, color: SAGE }} textStyle={textStyle}>
              {'ATTRIBUTED REVENUE'}
            </MockText>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <MockText
                style={{ fontFamily: NEWSREADER_STACK, fontSize: 49, lineHeight: '55px', fontWeight: 600, letterSpacing: -0.8, color: '#ffffff' }}
                textStyle={textStyle}
              >
                {'$23,195'}
              </MockText>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                <ChangePill icon={FIGMA_CAMPAIGN_ASSETS.upLime} value="23.0%" fill="#344c2e" ink={LIME} assetUrl={assetUrl} textStyle={textStyle} />
                <MockText style={{ ...CAPTION_2, color: SAGE }} textStyle={textStyle}>
                  {'vs. prior period'}
                </MockText>
              </div>
            </div>
          </div>

          <RevenueChart axes={p.chartAxes} draw={p.chartDraw} textStyle={textStyle} />

          <div aria-hidden style={{ width: '100%', height: 1, background: RULE, flexShrink: 0 }} />
          <MetricRow metrics={[METRICS[0], METRICS[1]]} height={98} t={[p.metricRoas, p.metricAdSpend]} assetUrl={assetUrl} textStyle={textStyle} />
          <div aria-hidden style={{ width: '100%', height: 1, background: RULE, flexShrink: 0 }} />
          <MetricRow metrics={[METRICS[2], METRICS[3]]} height={97} t={[p.metricOrders, p.metricCostPerOrder]} assetUrl={assetUrl} textStyle={textStyle} />
        </div>
      </div>

      <div style={{ width: MOTION_MOCK.width, height: 79, padding: '9px 16px 5px', boxSizing: 'border-box', flexShrink: 0 }}>
        <div
          data-campaign="the-read"
          style={{
            width: '100%',
            padding: '6px 14px',
            boxSizing: 'border-box',
            borderRadius: 16,
            border: '1px solid #d9d5c1',
            background: '#fbf9f0',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 2,
            overflow: 'hidden',
            ...riseStyle(p.theRead, 10, 0.98),
          }}
        >
          <MockText style={{ fontFamily: MONO_STACK, fontSize: 10, lineHeight: '13px', fontWeight: 400, letterSpacing: 1.25, color: '#59634e' }} textStyle={textStyle}>
            {'THE READ'}
          </MockText>
          <p style={{ margin: 0, width: '100%', fontSize: 13, lineHeight: '18px', fontWeight: 400, color: PINE, ...textStyle }}>
            <span style={{ fontWeight: 600 }}>{screenText(locale, 'Holiday Gift Guide')}</span>
            {screenText(locale, ' is earning a 5.0x return. It has budget headroom.')}
          </p>
        </div>
      </div>

      <MotionMockTabBar assetUrl={assetUrl} theme={TAB_THEME} />
    </MotionMockScreen>
  );
}
