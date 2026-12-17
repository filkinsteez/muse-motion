import { SpaceLocale } from '../strings';
import { SkiBackground } from './SkiBackground';
import type { JSX } from 'react';
import type { Frame, Locale, Project, SpaceFlowCue } from '../../../engine/schema';
import { FONT_STACK, langAttr } from '../../../styles/text';
import type { AssetUrl } from '../familyHub/parts';
import { FIGMA_SCREEN, FigmaPlaceholderPill } from '../figmaShared';
import { COLORS, Img, SKI_TRIP_ASSETS, pressScale } from './parts';
import { ActionInviteSheet, CollaboratorsSheet, PermissionsMenu, PickerSheet } from './sheets';
import { collaboratorFlowFinished, collaboratorFlowProgress, resolveCollaboratorSteps } from './timeline';

export interface FigmaSkiTripCollaboratorsSpaceProps {
  frame: Frame;
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string;
  animate?: boolean;
  flow?: readonly SpaceFlowCue[];
  placeholderReason?: string;
}

// Nav glass crops are 64pt squares centred on Figma's 44pt buttons (menu x 20, avatar x 174.5, more x 329; y 60).
const NAV_CROP = 64;
const NAV_TOP = 50;

/**
 * Pixel-faithful, keyframed rebuild of the Figma "Weekend Ski Trip" collaborator flow (170:1800 → 59:25760):
 * ••• → action sheet → Invite collaborators → picker → Jay checked → Invite → 2 Collaborators → Can edit.
 * Every step is driven by the screen state's `flow` cues, so the whole flow can be retimed from project data.
 */
export function FigmaSkiTripCollaboratorsSpace(props: FigmaSkiTripCollaboratorsSpaceProps): JSX.Element {
  const { assetUrl } = props;
  const p =
    props.animate === false
      ? collaboratorFlowFinished()
      : collaboratorFlowProgress(props.frame, resolveCollaboratorSteps(props.flow, props.fps), props.fps);
  const showActionSheet = p.actionSheet > 0 && p.picker < 1;
  const showPicker = p.picker > 0 && p.pickerDismiss < 1;
  const showMenu = p.menu > 0 && p.menuClose < 1;

  return (
    <div
      lang={langAttr(props.locale)}
      data-space-screen="figma-ski-trip-collaborators"
      style={{
        position: 'relative',
        width: FIGMA_SCREEN.width,
        height: FIGMA_SCREEN.height,
        overflow: 'hidden',
        borderRadius: FIGMA_SCREEN.radius,
        background: '#0b1a2a',
        color: COLORS.ink,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      <SkiBackground assetUrl={assetUrl} locale={props.locale} />
      <Img assetUrl={assetUrl} src={SKI_TRIP_ASSETS.navMenu} x={10} y={NAV_TOP} w={NAV_CROP} h={NAV_CROP} />
      <Img assetUrl={assetUrl} src={SKI_TRIP_ASSETS.navAvatar} x={165} y={NAV_TOP} w={NAV_CROP} h={NAV_CROP} />
      <div data-collab-nav-more="" style={{ position: 'absolute', left: 319, top: NAV_TOP, width: NAV_CROP, height: NAV_CROP, transform: pressScale(p.pressMore, 0.1) }}>
        <Img assetUrl={assetUrl} src={SKI_TRIP_ASSETS.navMore} x={0} y={0} w={NAV_CROP} h={NAV_CROP} />
        {p.pressMore > 0 ? (
          <div style={{ position: 'absolute', left: 10, top: 10, width: 44, height: 44, borderRadius: 9999, background: '#ffffff', opacity: 0.24 * p.pressMore }} />
        ) : null}
      </div>

      {p.actionSheet > 0 ? (
        <div aria-hidden style={{ position: 'absolute', inset: 0, background: COLORS.scrim, opacity: p.actionSheet < 1 ? p.actionSheet : undefined }} />
      ) : null}
      <SpaceLocale.Provider value={props.locale}>
        {showActionSheet ? (
          <ActionInviteSheet
            assetUrl={assetUrl}
            present={p.actionSheet}
            morph={p.inviteSheet}
            highlight={p.pressInvite}
            pressButton={p.pressPicker}
          />
        ) : null}
        {showPicker ? (
          <PickerSheet
            assetUrl={assetUrl}
            present={p.picker}
            dismiss={p.pickerDismiss}
            select={p.select}
            pressSelect={p.pressSelect}
            pressSend={p.pressSend}
          />
        ) : null}
        {p.collaborators > 0 ? (
          <CollaboratorsSheet assetUrl={assetUrl} present={p.collaborators} pressMore={p.pressPermissions} role={p.role} />
        ) : null}
        {showMenu ? (
          <PermissionsMenu assetUrl={assetUrl} open={p.menu} fade={p.menuFade} close={p.menuClose} edit={p.edit} pressEdit={p.pressEdit} />
        ) : null}
      </SpaceLocale.Provider>
      <FigmaPlaceholderPill show={props.showPlaceholderLabel} reason={props.placeholderReason} />
    </div>
  );
}
