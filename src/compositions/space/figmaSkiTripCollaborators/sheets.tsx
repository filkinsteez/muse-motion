import { useSpaceCopy } from '../strings';
import type { JSX } from 'react';
import { EASINGS, clamp } from '../../../engine/easing';
import type { AssetUrl } from '../familyHub/parts';
import { lerp, span } from '../familyHub/timeline';
import { enterStyle, exitStyle } from '../motion';
import {
  AVATARS,
  Avatar,
  COLORS,
  GLYPHS,
  GlassCircle,
  Glyph,
  Img,
  Label,
  SHADOWS,
  SKI_TRIP_ASSETS,
  SheetPanel,
  pressScale,
  textStyle,
  translate,
} from './parts';

const SCREEN_H = 852;
const HALF_SHEET = { left: 8, width: 377, radius: 44, bottom: 844 } as const;
// Figma 59:14897 (action sheet, 350 tall) morphs into 59:15128 (invite explainer, 313 tall) with the same bottom edge.
const ACTION_TOP = 494;
const INVITE_TOP = 531;
const MORPH_DROP = INVITE_TOP - ACTION_TOP;
const FULL_SHEET_TOP = 62; // Figma 59:24109
const COLLAB_TOP = 465; // Figma 92:2409
const MENU = { left: 155, top: 533, width: 215, height: 204 } as const; // Figma 59:25346
// The permissions menu grows out of Jay's ••• button (its centre in menu coordinates).
const MENU_ORIGIN = { x: 192, y: 177 } as const;
const OFFSCREEN_PAD = 30;

const ease = EASINGS.easeInOutCubic;

function Grabber(props: { x: number; y: number; width: number; opacity?: number }): JSX.Element {
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        left: props.x,
        top: props.y,
        width: props.width,
        height: 5,
        borderRadius: 9999,
        background: COLORS.grabber,
        opacity: props.opacity,
      }}
    />
  );
}

function Divider(props: { y: number; width: number; shift?: number }): JSX.Element {
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        left: 0,
        top: props.y,
        width: props.width,
        height: 1,
        background: COLORS.divider,
        transform: translate(0, props.shift ?? 0),
      }}
    />
  );
}

function BlueButton(props: { x: number; y: number; width: number; label: string; press: number }): JSX.Element {
  const copy = useSpaceCopy();
  return (
    <div
      style={{
        position: 'absolute',
        left: props.x,
        top: props.y,
        width: props.width,
        height: 44,
        borderRadius: 9999,
        background: COLORS.blue,
        overflow: 'hidden',
        transform: pressScale(props.press, 0.03),
      }}
    >
      <p style={{ ...textStyle('bodyMedium', '#ffffff'), position: 'absolute', left: 0, top: 11, width: props.width, textAlign: 'center' }}>
        {copy(props.label)}
      </p>
      {props.press > 0 ? <div style={{ position: 'absolute', inset: 0, background: '#000000', opacity: 0.16 * props.press }} /> : null}
    </div>
  );
}

const ACTION_ROWS = [
  { glyph: GLYPHS.userBadgePlus, label: 'Invite collaborators', destructive: false },
  { glyph: GLYPHS.globe, label: 'Share link', destructive: false },
  { glyph: GLYPHS.pencil, label: 'Rename', destructive: false },
  { glyph: GLYPHS.speechBubble, label: 'Delete', destructive: true },
] as const;

/**
 * Figma 59:13608 / 92:2091 (action sheet, "Invite collaborators" pressed) morphing into 59:15123 (invite explainer):
 * the top edge glides down 37pt while the header settles under a grabber, the list dissolves and the explainer copy
 * and button rise in.
 */
export function ActionInviteSheet(props: {
  assetUrl: AssetUrl;
  present: number;
  morph: number;
  highlight: number;
  pressButton: number;
}): JSX.Element {
  const { assetUrl, morph: m } = props;
  const drop = MORPH_DROP * m;
  const headerShift = drop + 10 * m;
  const listOpacity = 1 - ease(span(m, 0, 0.4));
  const explainer = ease(span(m, 0.2, 0.78));
  const subtitle = ease(span(m, 0.15, 0.7));
  return (
    <div
      data-collab-sheet="action"
      style={{
        position: 'absolute',
        left: HALF_SHEET.left,
        top: ACTION_TOP,
        width: HALF_SHEET.width,
        height: HALF_SHEET.bottom - ACTION_TOP,
        transform: translate(0, (1 - props.present) * (SCREEN_H - ACTION_TOP + OFFSCREEN_PAD)),
      }}
    >
      <SheetPanel
        screenLeft={HALF_SHEET.left}
        screenTop={ACTION_TOP}
        width={HALF_SHEET.width}
        height={HALF_SHEET.bottom - ACTION_TOP}
        inset={drop}
        radius={HALF_SHEET.radius}
        bottom="floating"
        background={COLORS.sheet}
        shadow={SHADOWS.sheet}
      />
      {m > 0 ? <Grabber x={170.5} y={9 + drop} width={36} opacity={ease(span(m, 0.25, 1))} /> : null}
      <div style={{ position: 'absolute', inset: 0, transform: translate(m, headerShift) }}>
        <Img assetUrl={assetUrl} src={SKI_TRIP_ASSETS.skiIcon} x={166.5} y={12} w={44} h={44} />
        <Label x={28} y={58} width={321} role="title3" align="center">
          Weekend Ski Trip
        </Label>
      </div>
      {m > 0 ? (
        <Label
          x={29}
          y={86}
          width={321}
          role="subheadline"
          align="center"
          wrap
          style={{ opacity: subtitle, transform: translate(0, headerShift + 6 * (1 - subtitle)) }}
        >
          Invite collaborators to view and use this space with you.
        </Label>
      ) : null}
      <Divider y={97} width={HALF_SHEET.width} shift={88 * m} />
      {listOpacity > 0 ? (
        <div data-collab-list="" style={{ position: 'absolute', inset: 0, opacity: listOpacity < 1 ? listOpacity : undefined, transform: translate(0, drop) }}>
          {props.highlight > 0 ? (
            <div
              style={{
                position: 'absolute',
                left: 6,
                top: 102,
                width: 365,
                height: 56,
                borderRadius: 24,
                background: COLORS.highlight,
                opacity: props.highlight,
              }}
            />
          ) : null}
          {ACTION_ROWS.map((row, i) => (
            <div key={row.label}>
              <Glyph assetUrl={assetUrl} glyph={row.glyph} x={16} y={102 + 56 * i + 16} frame={24} />
              <Label x={54} y={102 + 56 * i + 17} role={row.destructive ? 'body' : 'bodyMedium'} color={row.destructive ? COLORS.destructive : COLORS.ink}>
                {row.label}
              </Label>
            </div>
          ))}
        </div>
      ) : null}
      {explainer > 0 ? (
        <div style={{ position: 'absolute', inset: 0, opacity: explainer < 1 ? explainer : undefined, transform: translate(0, 10 * (1 - explainer)) }}>
          <Label x={24} y={202} width={329} role="caption1" color={COLORS.secondary} align="center" wrap>
            This space may include your personal information. Review before sharing. Future edits to the space, including those by
            your news, will automatically be visible.
          </Label>
          <BlueButton x={24} y={274} width={329} label="Invite collaborators" press={props.pressButton} />
        </div>
      ) : null}
    </div>
  );
}

type Badge = 'muse' | 'instagram';

const JAY = { avatar: AVATARS.jay, name: 'Jay Lovren', handle: 'on Muse', badge: 'muse' } as const;
const PEOPLE: readonly { avatar: string; name: string; handle: string; badge: Badge }[] = [
  JAY,
  { avatar: AVATARS.luis, name: 'Luis Theron', handle: 'on Muse', badge: 'muse' },
  { avatar: AVATARS.priya, name: 'Priya Parekh', handle: 'on Muse', badge: 'muse' },
  { avatar: AVATARS.amisha, name: 'Amisha Sheth', handle: 'on Muse', badge: 'muse' },
  { avatar: AVATARS.maja, name: 'Maja Kos', handle: '@sara400', badge: 'instagram' },
  { avatar: AVATARS.michal, name: 'Michal Dutta', handle: 'on Muse', badge: 'muse' },
  { avatar: AVATARS.polly, name: 'Polly Winters', handle: '@winters', badge: 'instagram' },
  { avatar: AVATARS.ante, name: 'Ante Koncoro', handle: '@koncoro', badge: 'instagram' },
  { avatar: AVATARS.lana, name: 'Lana Novosel', handle: '@koncoro', badge: 'instagram' },
];
const ROWS_TOP = 223; // Figma 59:24134 sits under the search field (y 155 + 68) until a chip pushes it down
const ROW_H = 68;
const CHIP_H = 91; // Figma 59:24868

function PersonBadge(props: { assetUrl: AssetUrl; badge: Badge; y: number }): JSX.Element {
  switch (props.badge) {
    case 'muse':
      return (
        <div
          style={{
            position: 'absolute',
            left: 42,
            top: props.y + 36,
            width: 20,
            height: 20,
            borderRadius: 100,
            background: COLORS.badge,
            boxShadow: SHADOWS.museBadge,
          }}
        >
          <Glyph assetUrl={props.assetUrl} glyph={GLYPHS.squiggle} x={4} y={4} frame={12} />
        </div>
      );
    case 'instagram':
      return (
        <div style={{ position: 'absolute', left: 47, top: props.y + 42, width: 15, height: 15, borderRadius: 100, background: COLORS.badge }}>
          <Glyph assetUrl={props.assetUrl} glyph={GLYPHS.instagram} x={1.5} y={1.5} frame={12} />
        </div>
      );
    default: {
      const unhandled: never = props.badge;
      throw new Error(`Unhandled badge: ${String(unhandled)}`);
    }
  }
}

function AddButton(props: { assetUrl: AssetUrl; y: number; checked: number; press: number }): JSX.Element {
  const { checked } = props;
  const checkScale = lerp(0.55, 1, checked);
  return (
    <GlassCircle x={333} y={props.y + 12} size={44} style={{ transform: pressScale(props.press, 0.1) }}>
      {checked > 0 ? <div style={{ position: 'absolute', inset: 0, borderRadius: 9999, background: COLORS.blue, opacity: checked }} /> : null}
      {checked < 1 ? (
        <Glyph
          assetUrl={props.assetUrl}
          glyph={GLYPHS.plus}
          x={12}
          y={12}
          frame={20}
          style={{ opacity: 1 - clamp(checked * 1.6, 0, 1), transform: `scale(${lerp(1, 0.6, checked).toFixed(4)})` }}
        />
      ) : null}
      {checked > 0 ? (
        <Glyph
          assetUrl={props.assetUrl}
          glyph={GLYPHS.check}
          x={12}
          y={12}
          frame={20}
          style={{ opacity: clamp(checked * 1.4, 0, 1), transform: checkScale < 1 ? `scale(${checkScale.toFixed(4)})` : undefined }}
        />
      ) : null}
    </GlassCircle>
  );
}

/** Figma 59:15227 → 59:24102: the full-height collaborator picker, with Jay checked into the chip tray. */
export function PickerSheet(props: {
  assetUrl: AssetUrl;
  present: number;
  dismiss: number;
  select: number;
  pressSelect: number;
  pressSend: number;
}): JSX.Element {
  const { assetUrl, select: s } = props;
  const travel = SCREEN_H - FULL_SHEET_TOP + OFFSCREEN_PAD;
  const chip = ease(span(s, 0.22, 0.9));
  const copy = useSpaceCopy();
  const invite = copy('Invite');
  const inviteWidth = invite.length > 6 ? 80 : 61;
  const rowsShift = CHIP_H * s;
  return (
    <div
      data-collab-sheet="picker"
      style={{
        position: 'absolute',
        left: 0,
        top: FULL_SHEET_TOP,
        width: 393,
        height: SCREEN_H - FULL_SHEET_TOP,
        transform: translate(0, (1 - props.present + props.dismiss) * travel),
      }}
    >
      <SheetPanel
        screenLeft={0}
        screenTop={FULL_SHEET_TOP}
        width={393}
        height={SCREEN_H - FULL_SHEET_TOP + 44}
        radius={44}
        bottom="offscreen"
        background={COLORS.fullSheet}
        shadow={SHADOWS.sheet}
      />
      <Grabber x={170.5} y={10} width={52} />

      <GlassCircle x={16} y={31} size={44}>
        <Glyph assetUrl={assetUrl} glyph={GLYPHS.chevronLeft} x={12} y={12} frame={20} />
      </GlassCircle>
      <Label x={72} y={39} width={229} role="title3Medium" align="center">
        Collaborators
      </Label>
      <div
        data-collab-invite=""
        style={{
          position: 'absolute',
          left: 377 - inviteWidth,
          top: 31,
          width: inviteWidth,
          height: 36,
          borderRadius: 9999,
          background: COLORS.blue,
          overflow: 'hidden',
          opacity: lerp(0.5, 1, s),
          transform: pressScale(props.pressSend, 0.07),
        }}
      >
        <p style={{ ...textStyle('subheadlineMedium', '#ffffff'), position: 'absolute', left: 0, top: 8, width: inviteWidth, textAlign: 'center' }}>{invite}</p>
        {props.pressSend > 0 ? <div style={{ position: 'absolute', inset: 0, background: '#000000', opacity: 0.16 * props.pressSend }} /> : null}
      </div>

      <div style={{ position: 'absolute', left: 16, top: 103, width: 40, height: 40, borderRadius: 200, background: COLORS.badge, boxShadow: SHADOWS.linkBadge }}>
        <Glyph assetUrl={assetUrl} glyph={GLYPHS.link} x={8} y={8} frame={24} />
      </div>
      <Label x={66} y={101} role="bodyMedium">
        Invite with a link
      </Label>
      <Label x={66} y={125} role="subheadline" color={COLORS.secondary}>
        Make a link to send to anyone
      </Label>

      <div
        style={{
          position: 'absolute',
          left: 16,
          top: 165,
          width: 361,
          height: 48,
          boxSizing: 'border-box',
          borderRadius: 9999,
          background: '#ffffff',
          border: `1px solid ${COLORS.divider}`,
        }}
      >
        <Glyph assetUrl={assetUrl} glyph={GLYPHS.userBadgeSearch} x={16} y={11} frame={24} />
        <Label x={54} y={12} role="body" color={COLORS.tertiary}>
          Search...
        </Label>
      </div>

      {chip > 0 ? (
        <div
          data-collab-chip=""
          style={{
            position: 'absolute',
            left: 16,
            top: ROWS_TOP,
            width: 361,
            height: CHIP_H,
            boxSizing: 'border-box',
            borderRadius: 20,
            background: '#ffffff',
            border: `1px solid ${COLORS.divider}`,
            opacity: chip < 1 ? chip : undefined,
            transformOrigin: '50% 0',
            transform: chip < 1 ? `translate(0, ${(-8 * (1 - chip)).toFixed(3)}px) scale(${lerp(0.96, 1, chip).toFixed(4)})` : undefined,
          }}
        >
          <Avatar assetUrl={assetUrl} src={JAY.avatar} x={20} y={12} size={52} />
          <div
            style={{
              position: 'absolute',
              left: 54,
              top: 12,
              width: 18,
              height: 18,
              borderRadius: 151.948,
              background: '#000000',
              boxShadow: SHADOWS.chipBadge,
            }}
          >
            <Glyph assetUrl={assetUrl} glyph={GLYPHS.x} x={2.5714} y={2.5714} frame={12.8571} />
          </div>
          <Label x={20} y={66} width={52} role="caption2" align="center">
            {JAY.name}
          </Label>
        </div>
      ) : null}

      {PEOPLE.map((person, i) => {
        const y = ROWS_TOP + ROW_H * i;
        return (
          <div
            key={person.name}
            data-collab-person={person.name}
            style={{
              position: 'absolute',
              left: 0,
              top: y,
              width: 393,
              height: ROW_H,
              background: COLORS.fullSheet,
              transform: translate(0, rowsShift),
            }}
          >
            <Avatar assetUrl={assetUrl} src={person.avatar} x={16} y={12} size={44} />
            <PersonBadge assetUrl={assetUrl} badge={person.badge} y={0} />
            <Label x={72} y={12} role="bodyMedium" color="#000000">
              {person.name}
            </Label>
            <Label x={72} y={36} role="subheadline" color={COLORS.secondary}>
              {person.handle}
            </Label>
            <AddButton assetUrl={assetUrl} y={0} checked={person === JAY ? s : 0} press={person === JAY ? props.pressSelect : 0} />
          </div>
        );
      })}
    </div>
  );
}

/** Figma 59:24870 / 59:25760: the "2 Collaborators" sheet; Jay's role cross-fades from Can view to Can edit. */
export function CollaboratorsSheet(props: { assetUrl: AssetUrl; present: number; pressMore: number; role: number }): JSX.Element {
  const { assetUrl, role } = props;
  return (
    <div
      data-collab-sheet="collaborators"
      style={{
        position: 'absolute',
        left: HALF_SHEET.left,
        top: COLLAB_TOP,
        width: HALF_SHEET.width,
        height: HALF_SHEET.bottom - COLLAB_TOP,
        transform: translate(0, (1 - props.present) * (SCREEN_H - COLLAB_TOP + OFFSCREEN_PAD)),
      }}
    >
      <SheetPanel
        screenLeft={HALF_SHEET.left}
        screenTop={COLLAB_TOP}
        width={HALF_SHEET.width}
        height={HALF_SHEET.bottom - COLLAB_TOP}
        radius={HALF_SHEET.radius}
        bottom="floating"
        background={COLORS.sheet}
        shadow={SHADOWS.sheet}
      />
      <Grabber x={170.5} y={9} width={36} />
      <Img assetUrl={assetUrl} src={SKI_TRIP_ASSETS.skiIcon} x={167.5} y={22} w={44} h={44} />
      <Label x={29} y={68} width={321} role="title3" align="center">
        Weekend Ski Trip
      </Label>
      <Label x={29} y={96} width={321} role="subheadline" align="center">
        2 Collaborators
      </Label>
      <Divider y={128} width={HALF_SHEET.width} />

      <Avatar assetUrl={assetUrl} src={AVATARS.you} x={16} y={149} size={44} />
      <Label x={72} y={149} role="bodyMedium" color="#000000">
        You
      </Label>
      <Label x={72} y={173} role="subheadline" color={COLORS.secondary}>
        Owner
      </Label>

      <Avatar assetUrl={assetUrl} src={AVATARS.jay} x={16} y={223} size={44} />
      <Label x={72} y={223} role="bodyMedium" color="#000000">
        Jay Lovren
      </Label>
      {role < 1 ? (
        <Label x={72} y={247} role="subheadline" color={COLORS.secondary} style={exitStyle(role)}>
          Can view
        </Label>
      ) : null}
      {role > 0 ? (
        <Label x={72} y={247} role="subheadline" color={COLORS.secondary} style={enterStyle(role)} >
          Can edit
        </Label>
      ) : null}
      <div
        data-collab-more=""
        style={{ position: 'absolute', left: 317, top: 223, width: 44, height: 44, borderRadius: 9999, transform: pressScale(props.pressMore, 0.08) }}
      >
        {props.pressMore > 0 ? <div style={{ position: 'absolute', inset: 0, borderRadius: 9999, background: '#000000', opacity: 0.07 * props.pressMore }} /> : null}
        <Glyph assetUrl={assetUrl} glyph={GLYPHS.ellipsis} x={12} y={12} frame={20} />
      </div>

      <BlueButton x={24} y={303} width={329} label="Invite collaborators" press={0} />
    </div>
  );
}

const MENU_ITEMS = [
  { glyph: GLYPHS.eye, label: 'Can view', destructive: false },
  { glyph: GLYPHS.hand, label: 'Can use', destructive: false },
  { glyph: GLYPHS.wrench, label: 'Can edit code', destructive: false },
  { glyph: GLYPHS.trash, label: 'Remove', destructive: true },
] as const;
const MENU_ROW_TOP = 42;
const MENU_ROW_H = 38;
const CHECK_HIDDEN_SCALE = 0.85;

/** A row's check, fading and scaling in place as `shown` goes 0 → 1. */
function MenuCheck(props: { row: number; shown: number; name: string }): JSX.Element | null {
  const { shown } = props;
  if (shown <= 0) return null;
  return (
    <svg
      aria-hidden
      data-collab-check={props.name}
      width={15}
      height={14}
      viewBox="0 0 15 14"
      style={{
        position: 'absolute',
        left: 183.3 - 7.5,
        top: MENU_ROW_TOP + MENU_ROW_H * props.row + 11.5,
        overflow: 'visible',
        opacity: shown < 1 ? shown : undefined,
        transform: shown < 1 ? `scale(${lerp(CHECK_HIDDEN_SCALE, 1, shown).toFixed(4)})` : undefined,
      }}
    >
      <path d="M1.6 7.6L5.6 11.8L13.4 1.9" fill="none" stroke="#1a1a1a" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Figma 59:25083 → 59:25515: Jay's permissions menu, growing out of his ••• button. The check doesn't travel: Can
 * view's dissolves away while Can edit code's dissolves in, both on the transition's spring.
 */
export function PermissionsMenu(props: {
  assetUrl: AssetUrl;
  open: number;
  fade: number;
  close: number;
  edit: number;
  pressEdit: number;
}): JSX.Element {
  const { assetUrl, open, close } = props;
  // Expand the pressed 44pt circle up and left, keeping its centre pinned to the ellipsis.
  const opacity = EASINGS.easeOutCubic(span(open, 0, 0.32)) * (1 - ease(close));
  const buttonScale = 44 / MENU.width;
  const scale = lerp(buttonScale, 1, open) * lerp(1, 0.9, close);
  const offset = buttonScale * (1 - open);
  return (
    <div
      data-collab-menu=""
      style={{
        position: 'absolute',
        left: MENU.left + (MENU_ORIGIN.x - MENU.width / 2) * offset,
        top: MENU.top + (MENU_ORIGIN.y - MENU.height / 2) * offset,
        width: MENU.width,
        height: MENU.height,
        borderRadius: lerp(22, 32, open) / lerp(buttonScale, 1, open),
        background: COLORS.menu,
        boxShadow: SHADOWS.menu,
        opacity: opacity < 1 ? opacity : undefined,
        transformOrigin: `${MENU_ORIGIN.x}px ${MENU_ORIGIN.y}px`,
        transform: Math.abs(scale - 1) > 1e-5 ? `scale(${scale.toFixed(5)})` : undefined,
      }}
    >
      <div style={{ position: 'absolute', inset: 0, opacity: props.fade }}>
        <Label x={24} y={14} role="footnote" color={COLORS.tertiary}>
          Jay Lovren
        </Label>
        {props.pressEdit > 0 ? (
          <div
            style={{
              position: 'absolute',
              left: 10,
              top: MENU_ROW_TOP + MENU_ROW_H * 2,
              width: 195,
              height: MENU_ROW_H,
              borderRadius: 14,
              background: '#000000',
              opacity: 0.06 * props.pressEdit,
            }}
          />
        ) : null}
        {MENU_ITEMS.map((item, i) => (
          <div key={item.label}>
            <Glyph assetUrl={assetUrl} glyph={item.glyph} x={26} y={MENU_ROW_TOP + MENU_ROW_H * i + 9} frame={20} />
            <Label x={58} y={MENU_ROW_TOP + MENU_ROW_H * i + 8} role="body" color={item.destructive ? COLORS.destructive : COLORS.ink}>
              {item.label}
            </Label>
          </div>
        ))}
        <MenuCheck row={0} shown={1 - props.edit} name="view" />
        <MenuCheck row={2} shown={props.edit} name="edit" />
      </div>
    </div>
  );
}
