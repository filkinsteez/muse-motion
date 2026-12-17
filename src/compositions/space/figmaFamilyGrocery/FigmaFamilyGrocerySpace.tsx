import type { CSSProperties, JSX } from 'react';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import type { AssetUrl } from '../familyHub/parts';
import { lerp } from '../familyHub/timeline';
import { riseStyle } from '../figmaShared';
import {
  MOTION_MOCK,
  MOTION_MOCK_ICONS,
  MockText,
  MotionMockNavBar,
  MotionMockScreen,
  MotionMockStatusBar,
  MotionMockTabBar,
  type MotionMockNavTheme,
  type MotionMockTabTheme,
} from '../figmaMotionMock';
import { useSpaceCopy, spaceString, spaceText } from '../strings';
import {
  FIGMA_GROCERY_STATIC_PROGRESS,
  figmaFamilyGroceryProgress,
  type FigmaGroceryProgress,
  type FigmaGroceryStep,
} from './timeline';

export interface FigmaFamilyGrocerySpaceProps {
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

export const FIGMA_GROCERY_ASSETS = {
  plus: `${ICONS}/plus-white.svg`,
  avocado: `${PARTS}/grocery-avocado.png`,
  lemon: `${PARTS}/grocery-lemon.png`,
  cherryTomato: `${PARTS}/grocery-cherry-tomato.png`,
  sourdough: `${PARTS}/grocery-sourdough.png`,
  bagels: `${PARTS}/grocery-bagels.png`,
} as const;

const INK = '#111112';
const INK_SECONDARY = '#00040996';
const DIVIDER = '#0000001a';
const CARD = '#fcfcfc';
const SCREEN = '#f3f4f5';

const PEOPLE = {
  mom: { name: 'Mom', initial: 'M', color: '#c74625' },
  dad: { name: 'Dad', initial: 'D', color: '#39774b' },
  maya: { name: 'Maya', initial: 'M', color: '#936b0a' },
  leo: { name: 'Leo', initial: 'L', color: '#3f74a4' },
} as const;
type Person = (typeof PEOPLE)[keyof typeof PEOPLE];

const CART_FILL_WIDTH = 53.1158;

const NAV_THEME: MotionMockNavTheme = {
  fill: '#ffffff',
  stroke: DIVIDER,
  leadingIcon: MOTION_MOCK_ICONS.chevronLeft,
  trailingIcon: MOTION_MOCK_ICONS.ellipsis,
};

const TAB_THEME: MotionMockTabTheme = {
  fill: '#fdfdfd',
  stroke: DIVIDER,
  selectedFill: '#e8eaec',
  icons: [
    `${ICONS}/tab-speech-bubble.svg`,
    `${ICONS}/tab-documents.svg`,
    `${ICONS}/tab-lightbulb.svg`,
    `${ICONS}/tab-square-check.svg`,
    `${ICONS}/tab-users.svg`,
  ],
  selected: 0,
};

const TYPE = {
  footnote: { fontSize: 13, lineHeight: '18px', fontWeight: 400 },
  body: { fontSize: 17, lineHeight: '22px', fontWeight: 500 },
  bodyEmphasized: { fontSize: 17, lineHeight: '22px', fontWeight: 600 },
  caption: { fontSize: 12, lineHeight: '16px', fontWeight: 500 },
} as const satisfies Record<string, CSSProperties>;

function Initial(props: { person: Person; size: 24 | 25; textStyle: CSSProperties; style?: CSSProperties }): JSX.Element {
  const copy = useSpaceCopy();
  const name = copy(props.person.name);
  return (
    <div
      style={{
        width: props.size,
        height: props.size,
        flexShrink: 0,
        borderRadius: 9999,
        background: props.person.color,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...props.style,
      }}
    >
      <MockText style={{ ...TYPE.caption, color: '#ffffff' }} textStyle={props.textStyle}>
        {name === props.person.name ? props.person.initial : name[0]}
      </MockText>
    </div>
  );
}

function ContributorChip(props: { id: string; person: Person; t: number; textStyle: CSSProperties }): JSX.Element {
  return (
    <div data-grocery={props.id} style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, ...riseStyle(props.t, 6, 1) }}>
      <Initial person={props.person} size={24} textStyle={props.textStyle} />
      <MockText style={{ ...TYPE.footnote, color: INK }} textStyle={props.textStyle}>
        {props.person.name}
      </MockText>
    </div>
  );
}

// Owner badges settle in without overshoot: ease-in-out scale from 70% with the fade.
function OwnerBadge(props: { id: string; person: Person; t: number; textStyle: CSSProperties }): JSX.Element {
  const t = props.t;
  return (
    <div
      data-grocery={props.id}
      style={{
        width: 25,
        height: 25,
        flexShrink: 0,
        opacity: t <= 0 ? 0 : t,
        transform: t < 1 ? `scale(${lerp(0.7, 1, t).toFixed(4)})` : undefined,
      }}
    >
      <Initial person={props.person} size={25} textStyle={props.textStyle} />
    </div>
  );
}

function SectionHeading(props: { id: string; title: string; count: string; t: number; textStyle: CSSProperties }): JSX.Element {
  return (
    <div data-grocery={props.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, ...riseStyle(props.t, 10, 1) }}>
      <MockText style={{ ...TYPE.bodyEmphasized, color: INK }} textStyle={props.textStyle}>
        {props.title}
      </MockText>
      <MockText style={{ ...TYPE.footnote, color: INK_SECONDARY }} textStyle={props.textStyle}>
        {props.count}
      </MockText>
    </div>
  );
}

interface GroceryItem {
  id: FigmaGroceryStep;
  owner: FigmaGroceryStep;
  name: string;
  quantity: string;
  note?: string;
  thumb: string;
  thumbHeight: number;
  person: Person;
}

const PRODUCE: readonly GroceryItem[] = [
  {
    id: 'avocados',
    owner: 'ownerAvocados',
    name: 'Avocados',
    quantity: '× 4',
    note: 'firm ones for later in the week',
    thumb: FIGMA_GROCERY_ASSETS.avocado,
    thumbHeight: 24,
    person: PEOPLE.dad,
  },
  { id: 'lemons', owner: 'ownerLemons', name: 'Lemons', quantity: '× 3', thumb: FIGMA_GROCERY_ASSETS.lemon, thumbHeight: 24, person: PEOPLE.mom },
  {
    id: 'cherryTomatoes',
    owner: 'ownerCherryTomatoes',
    name: 'Cherry tomatoes',
    quantity: '× 1 pint',
    note: "for Maya's lunchbox",
    thumb: FIGMA_GROCERY_ASSETS.cherryTomato,
    thumbHeight: 24,
    person: PEOPLE.maya,
  },
];

const BAKERY: readonly GroceryItem[] = [
  {
    id: 'sourdough',
    owner: 'ownerSourdough',
    name: 'Sourdough loaf',
    quantity: '× 1',
    note: 'the good one from the front table',
    thumb: FIGMA_GROCERY_ASSETS.sourdough,
    thumbHeight: 24,
    person: PEOPLE.dad,
  },
  {
    id: 'bagels',
    owner: 'ownerBagels',
    name: 'Bagels',
    quantity: '× 6-pack',
    note: 'everything + plain, half and half',
    thumb: FIGMA_GROCERY_ASSETS.bagels,
    thumbHeight: 20.16,
    person: PEOPLE.leo,
  },
];

// Figma "Standard List Cell": 66px with a note line (top aligned, 12px top padding), 48px without (centered).
function ItemRow(props: { item: GroceryItem; p: FigmaGroceryProgress; assetUrl: AssetUrl; divider: boolean; textStyle: CSSProperties }): JSX.Element {
  const { item, textStyle } = props;
  const t = props.p[item.id];
  const copy = useSpaceCopy();
  const twoLine = item.note !== undefined;
  return (
    <>
      {props.divider ? (
        <div aria-hidden style={{ width: '100%', padding: '0 12px', boxSizing: 'border-box', flexShrink: 0, opacity: t }}>
          <div style={{ height: 1, background: DIVIDER }} />
        </div>
      ) : null}
      <div
        style={{
          width: '100%',
          height: twoLine ? 66 : 48,
          padding: twoLine ? '12px 12px 0' : '0 12px',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: twoLine ? 'flex-start' : 'center',
          gap: 8,
          flexShrink: 0,
        }}
      >
        <div data-grocery={item.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: '1 0 0', minWidth: 1, ...riseStyle(t, 8, 1) }}>
          <div
            aria-hidden
            style={{
              width: 22.4,
              height: 22.4,
              flexShrink: 0,
              boxSizing: 'border-box',
              borderRadius: 11.2,
              border: `1.568px solid ${INK_SECONDARY}`,
              marginTop: twoLine ? 0 : 0.8,
            }}
          />
          <ReadyImage src={props.assetUrl(item.thumb)} style={{ width: 24, height: item.thumbHeight, flexShrink: 0, display: 'block' }} />
          <div style={{ flex: '1 0 0', minWidth: 1, display: 'flex', flexDirection: 'column', gap: 2, overflow: 'hidden', marginTop: twoLine ? 0 : 1 }}>
            {/* The 13px quantity shares the 17/22 baseline; line-height 0 keeps it from growing the 22px line. */}
            <p style={{ margin: 0, whiteSpace: 'pre', ...TYPE.body, color: INK, ...textStyle }}>
              {`${copy(item.name)}  `}
              <span style={{ fontSize: 13, lineHeight: 0, fontWeight: 500, color: INK_SECONDARY }}>{copy(item.quantity)}</span>
            </p>
            {item.note ? (
              <MockText style={{ ...TYPE.footnote, color: INK_SECONDARY }} textStyle={textStyle}>
                {item.note}
              </MockText>
            ) : null}
          </div>
        </div>
        <OwnerBadge id={`${item.id}-owner`} person={item.person} t={props.p[item.owner]} textStyle={textStyle} />
      </div>
    </>
  );
}

function ItemList(props: {
  id: string;
  items: readonly GroceryItem[];
  t: number;
  p: FigmaGroceryProgress;
  assetUrl: AssetUrl;
  textStyle: CSSProperties;
}): JSX.Element {
  return (
    <div
      data-grocery={props.id}
      style={{
        width: '100%',
        boxSizing: 'border-box',
        background: CARD,
        border: `0.8px solid ${DIVIDER}`,
        borderRadius: 16,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        ...riseStyle(props.t, 14, 0.98),
      }}
    >
      {props.items.map((item, i) => (
        <ItemRow key={item.id} item={item} p={props.p} assetUrl={props.assetUrl} divider={i > 0} textStyle={props.textStyle} />
      ))}
    </div>
  );
}

// Pixel-faithful motion-design React Space for Figma 173:4915 ("Family Grocery List").
export function FigmaFamilyGrocerySpace(props: FigmaFamilyGrocerySpaceProps): JSX.Element {
  const { locale, assetUrl, project, beatId } = props;
  const p = props.animate === false ? FIGMA_GROCERY_STATIC_PROGRESS : figmaFamilyGroceryProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  const navLabels = {
    leading: spaceText(project, locale, beatId, 'back', 'Back'),
    trailing: spaceString(project, locale, beatId, 'more'),
  };

  return (
    <MotionMockScreen
      screenId="figma-family-grocery"
      locale={locale}
      background={SCREEN}
      ink={INK}
      showPlaceholderLabel={props.showPlaceholderLabel}
      placeholderReason={props.placeholderReason}
    >
      <div style={{ position: 'relative', width: MOTION_MOCK.width, height: 114, flexShrink: 0 }}>
        <MotionMockNavBar assetUrl={assetUrl} reveal={p.navTitle} theme={NAV_THEME} labels={navLabels} />
        <MotionMockStatusBar assetUrl={assetUrl} time="11:33" indicator="focus" batteryLevel="70" />
      </div>

      <div
        style={{
          width: MOTION_MOCK.width,
          height: 222,
          padding: '16px 16px 0',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 8,
          flexShrink: 0,
        }}
      >
        <MockText style={{ fontSize: 28, lineHeight: '34px', fontWeight: 500, color: INK, ...riseStyle(p.navTitle, 12, 1) }} textStyle={textStyle}>
          {'Family Grocery List'}
        </MockText>

        <div
          data-grocery="add"
          style={{
            width: '100%',
            padding: '11px 16px',
            boxSizing: 'border-box',
            borderRadius: 16,
            background: INK,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            flexShrink: 0,
            ...riseStyle(p.addButton, 12, 0.98),
          }}
        >
          <ReadyImage src={assetUrl(FIGMA_GROCERY_ASSETS.plus)} style={{ width: 20, height: 20, display: 'block' }} />
          <MockText style={{ ...TYPE.body, color: '#ffffff' }} textStyle={textStyle}>
            {'Add'}
          </MockText>
        </div>

        <div
          data-grocery="family-card"
          style={{
            width: '100%',
            padding: '12px 16px',
            boxSizing: 'border-box',
            borderRadius: 16,
            background: CARD,
            border: `0.8px solid ${DIVIDER}`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 8,
            flexShrink: 0,
            ...riseStyle(p.familyCard, 14, 0.98),
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <ContributorChip id="chip-mom" person={PEOPLE.mom} t={p.chipMom} textStyle={textStyle} />
            <ContributorChip id="chip-dad" person={PEOPLE.dad} t={p.chipDad} textStyle={textStyle} />
            <ContributorChip id="chip-maya" person={PEOPLE.maya} t={p.chipMaya} textStyle={textStyle} />
            <ContributorChip id="chip-leo" person={PEOPLE.leo} t={p.chipLeo} textStyle={textStyle} />
          </div>
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
            <MockText style={{ ...TYPE.footnote, color: INK }} textStyle={textStyle}>
              {'3 of 19 in the cart'}
            </MockText>
            <div style={{ width: '100%', height: 5, borderRadius: 9999, background: DIVIDER, display: 'flex' }}>
              <div
                data-grocery="cart-fill"
                style={{ width: Number((CART_FILL_WIDTH * p.cartFill).toFixed(3)), height: 5, borderRadius: 2.5, background: '#31794a', flexShrink: 0 }}
              />
            </div>
          </div>
        </div>
      </div>

      <div
        style={{
          width: MOTION_MOCK.width,
          height: 452,
          padding: '8px 16px 0',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 16,
          flexShrink: 0,
        }}
      >
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
          <SectionHeading id="produce-heading" title="Produce" count="3 items" t={p.produceHeading} textStyle={textStyle} />
          <ItemList id="produce-list" items={PRODUCE} t={p.produceCard} p={p} assetUrl={assetUrl} textStyle={textStyle} />
        </div>
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
          <SectionHeading id="bakery-heading" title="Bakery" count="2 items" t={p.bakeryHeading} textStyle={textStyle} />
          <ItemList id="bakery-list" items={BAKERY} t={p.bakeryCard} p={p} assetUrl={assetUrl} textStyle={textStyle} />
        </div>
        <SectionHeading id="dairy-heading" title="Dairy & Eggs" count="4 items" t={p.dairyHeading} textStyle={textStyle} />
      </div>

      <MotionMockTabBar assetUrl={assetUrl} theme={TAB_THEME} />
    </MotionMockScreen>
  );
}
