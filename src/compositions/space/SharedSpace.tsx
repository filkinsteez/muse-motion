import type { JSX } from 'react';
import type { Frame, Locale, Project, SpaceFlowCue } from '../../engine/schema';
import { FONT_STACK, langAttr } from '../../styles/text';
import { buildSchedule } from './animation';
import { FamilyHubSpace } from './familyHub/FamilyHubSpace';
import { FigmaDecemberInvoicesSpace } from './figmaDecemberInvoices/FigmaDecemberInvoicesSpace';
import { FigmaFamilyGrocerySpace } from './figmaFamilyGrocery/FigmaFamilyGrocerySpace';
import { FigmaFriendsTripSpace } from './figmaFriendsTrip/FigmaFriendsTripSpace';
import { FigmaMarathonTrainingSpace } from './figmaMarathonTraining/FigmaMarathonTrainingSpace';
import { FigmaQ4CampaignSpace } from './figmaQ4Campaign/FigmaQ4CampaignSpace';
import { FigmaSaturdayShoppingSpace } from './figmaSaturdayShopping/FigmaSaturdayShoppingSpace';
import { FigmaSkiTripCollaboratorsSpace } from './figmaSkiTripCollaborators/FigmaSkiTripCollaboratorsSpace';
import { GirlsMountainWeekendSpace } from './girlsMountainWeekend/GirlsMountainWeekendSpace';
import { InvoicesSpace } from './invoices/InvoicesSpace';
import { MealPlannerSpace } from './mealPlanner/MealPlannerSpace';
import { MuseNetworkSpace } from './museNetwork/MuseNetworkSpace';
import { ProjectDashboardSpace } from './projectDashboard/ProjectDashboardSpace';
import { SkiLiftTicketsSpace } from './skiLiftTickets/SkiLiftTicketsSpace';
import { SkiWeekendSpace } from './skiWeekend/SkiWeekendSpace';
import { SpaceContent } from './SpaceContent';
import { SpaceNavBar } from './SpaceNavBar';
import { DEFAULT_SPACE, spaceStandInReason, type SpaceId } from './spaces';
import { spaceString } from './strings';
import { COLORS, FRAME_RADIUS, SPACE_SCREEN, TYPE_PLACEHOLDER } from './tokens';

export { SPACE_SCREEN } from './tokens';
export { SPACE_IDS, type SpaceId } from './spaces';

export interface SharedSpaceProps {
  frame: Frame; // space clock = beatFrame - screenStartFrame - (buildStart ?? 0); may be negative
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: (path: string) => string;
  showPlaceholderLabel: boolean;
  beatId?: string; // scopes the `space:<beatId>:<key>` localization keys
  build?: boolean; // default true; false shows the finished design at every frame
  showHumanPhotos?: boolean; // default true; false renders circular initial badges in spaces with member portraits
  showInvitations?: boolean; // default true; false keeps figma-friends-trip on 161:1410 without the invitations banner
  flow?: readonly SpaceFlowCue[]; // figma-ski-trip-collaborators tap timing (omitted steps keep their defaults)
  placeholderReason?: string; // labels the screen as a placeholder when showPlaceholderLabel is on
  space?: SpaceId; // default 'field-notebook', a stand-in that is always labeled as a placeholder
}

// Every space renders at SPACE_SCREEN (393x852) logical px with its chrome present from the first frame.
// 'field-notebook' is Figma 8:702 (captured content regions build in BUILD_ORDER); 'family-hub' is the
// Before → After → Reaction payoff from Figma 39:2320 / 39:2346 / 39:2372; 'invoices' is 39:2476 → 39:2501;
// 'ski-weekend' is Before → Booked → Packing from 39:2398 / 39:2424 / 39:2450; 'ski-lift-tickets' is the
// two-phase Confirm lift tickets → Ski weekend Space scroll payoff.
export function SharedSpace(props: SharedSpaceProps): JSX.Element {
  const standIn = spaceStandInReason(props);
  const space = props.space ?? DEFAULT_SPACE;
  const commonProps = {
    frame: props.frame,
    fps: props.fps,
    locale: props.locale,
    project: props.project,
    assetUrl: props.assetUrl,
    showPlaceholderLabel: props.showPlaceholderLabel,
    beatId: props.beatId,
    animate: props.build !== false,
    placeholderReason: standIn ?? undefined,
  };
  switch (space) {
    case 'figma-ski-trip-collaborators':
      return <FigmaSkiTripCollaboratorsSpace {...commonProps} flow={props.flow} />;
    case 'figma-family-grocery':
      return <FigmaFamilyGrocerySpace {...commonProps} />;
    case 'figma-marathon-training':
      return <FigmaMarathonTrainingSpace {...commonProps} />;
    case 'figma-q4-campaign':
      return <FigmaQ4CampaignSpace {...commonProps} />;
    case 'figma-december-invoices':
      return <FigmaDecemberInvoicesSpace {...commonProps} />;
    case 'figma-saturday-shopping':
      return <FigmaSaturdayShoppingSpace {...commonProps} />;
    case 'figma-friends-trip':
      return <FigmaFriendsTripSpace {...commonProps} showInvitations={props.showInvitations} />;
    case 'project-dashboard':
      return <ProjectDashboardSpace {...commonProps} />;
    case 'meal-planner':
      return <MealPlannerSpace {...commonProps} />;
    case 'girls-mountain-weekend':
      return <GirlsMountainWeekendSpace {...commonProps} showHumanPhotos={props.showHumanPhotos} />;
    case 'muse-network':
      return <MuseNetworkSpace {...commonProps} />;
    case 'ski-lift-tickets':
      return <SkiLiftTicketsSpace {...commonProps} />;
    case 'ski-weekend':
      return <SkiWeekendSpace {...commonProps} />;
    case 'invoices':
      return <InvoicesSpace {...commonProps} />;
    case 'family-hub':
      return <FamilyHubSpace {...commonProps} />;
    case 'field-notebook':
      break;
    default: {
      const unhandled: never = space;
      throw new Error(`Unhandled SpaceId: ${String(unhandled)}`);
    }
  }
  const { project, locale, beatId } = props;
  const text = (key: Parameters<typeof spaceString>[3]) => spaceString(project, locale, beatId, key);
  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="sharedSpace"
      style={{
        position: 'relative',
        width: SPACE_SCREEN.width,
        height: SPACE_SCREEN.height,
        overflow: 'hidden',
        borderRadius: FRAME_RADIUS,
        background: COLORS.background,
        fontFamily: FONT_STACK,
        isolation: 'isolate',
      }}
    >
      <SpaceContent
        frame={props.frame}
        schedule={props.build === false ? null : buildSchedule(props.fps)}
        assetUrl={props.assetUrl}
        label={text('content')}
      />
      <SpaceNavBar assetUrl={props.assetUrl} labels={{ menu: text('menu'), more: text('more'), avatar: text('avatar') }} />
      {props.showPlaceholderLabel && standIn ? (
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
              background: COLORS.placeholderFill,
              color: COLORS.placeholderText,
              ...TYPE_PLACEHOLDER,
              letterSpacing: 0.2,
              textAlign: 'center',
            }}
          >
            {`PLACEHOLDER — ${standIn}`}
          </div>
        </div>
      ) : null}
    </div>
  );
}
