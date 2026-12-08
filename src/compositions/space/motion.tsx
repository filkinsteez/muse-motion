import { useId, type CSSProperties, type JSX } from 'react';
import { EASINGS } from '../../engine/easing';
import { span } from './familyHub/timeline';

// Shared, frame-pure motion for the Shared Space payoffs. Every value is a continuous function of a step's
// progress (fractional frames included) so 180° motion blur sub-frames interpolate instead of stepping.

/** Eased sub-range [from, to] of a step's progress. */
export function phase(t: number, from: number, to: number, ease: (x: number) => number = EASINGS.easeInOutCubic): number {
  return ease(span(t, from, to));
}

/** A small overshoot that settles at exactly 1 (iOS-style spring pop). */
export function springPop(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c1 = 1.2;
  const u = t - 1;
  return 1 + (c1 + 1) * u * u * u + c1 * u * u;
}

// Transforms here stay 2D: a 3D transform (translate3d, translateZ, perspective) promotes the element to a
// compositor layer, which drags the whole phone screen onto the compositor and its text snaps to whole pixels
// again during the payoff push-in (see MOVING_FRONT_ON_TURN_DEG in device3d/homography.ts).

/** The outgoing half of a cross-fade: fades while lifting 4px and shrinking 2%. */
export function exitStyle(e: number): CSSProperties {
  if (e <= 0) return {};
  return { opacity: 1 - e, transform: `translate(0, ${-4 * e}px) scale(${1 - 0.02 * e})` };
}

/** The incoming half of a cross-fade: fades in while settling up 6px from 97% scale. */
export function enterStyle(e: number): CSSProperties {
  if (e >= 1) return {};
  return { opacity: e, transform: `translate(0, ${6 * (1 - e)}px) scale(${0.97 + 0.03 * e})` };
}

export interface CheckIcon {
  box: number; // viewBox side
  d: string; // the Figma check outline
  fill: string;
  centerline: string; // stroke path the reveal follows (short leg, then long leg)
  cover: number; // mask stroke width wide enough to cover the outline
}

// The Figma check outlines (assets/figma/space/assets/*-check.svg) with the centrelines they are drawn along.
export const CHECKS = {
  checkbox: {
    box: 12,
    d: 'M9.84884 1.95231C10.0134 1.73058 10.3263 1.68427 10.5481 1.84879C10.7696 2.01338 10.8161 2.32632 10.6516 2.54801L4.90158 10.298C4.81098 10.42 4.66968 10.4943 4.51779 10.4997C4.36587 10.505 4.21979 10.4407 4.12082 10.3254L1.12082 6.82536C0.941126 6.61572 0.965421 6.30049 1.17502 6.12077C1.38468 5.94109 1.69991 5.96532 1.87961 6.17496L4.47189 9.19938L9.84884 1.95231Z',
    fill: '#FCFCFC',
    centerline: 'M1.5 6.5L4.5 9.85L10.2 2.2',
    cover: 2.6,
  },
  assigned: {
    box: 20,
    d: 'M16.3304 3.19198C16.6389 2.77622 17.2256 2.68911 17.6414 2.99749C18.0571 3.30598 18.1443 3.89275 17.8359 4.30852L8.25258 17.2252C8.08264 17.4541 7.81727 17.5936 7.53237 17.6036C7.2476 17.6135 6.97323 17.4936 6.78774 17.2773L1.78774 11.4439C1.45085 11.0509 1.49657 10.4585 1.88946 10.1215C2.28258 9.78455 2.87493 9.83012 3.21189 10.2232L7.44692 15.1646L16.3304 3.19198Z',
    fill: '#0866FF',
    centerline: 'M2.5 10.83L7.5 16.45L17.09 3.75',
    cover: 4.4,
  },
  sent: {
    box: 29,
    d: 'M23.6791 4.62838C24.1263 4.02552 24.9771 3.89921 25.5801 4.34635C26.1828 4.79367 26.3092 5.64449 25.8621 6.24735L11.9662 24.9765C11.7198 25.3084 11.335 25.5107 10.9219 25.5252C10.509 25.5395 10.1112 25.3657 9.84222 25.052L2.59222 16.5937C2.10373 16.0238 2.17003 15.1648 2.73972 14.6762C3.30974 14.1876 4.16865 14.2537 4.65724 14.8237L10.798 21.9887L23.6791 4.62838Z',
    fill: '#FFFFFF',
    centerline: 'M3.62 15.62L10.85 23.6L24.77 5.44',
    cover: 6.4,
  },
} as const satisfies Record<string, CheckIcon>;

/**
 * A check that draws itself: the exact Figma outline is revealed through a mask whose round-capped centreline
 * grows with `t` (strokeDashoffset), so the finished frame is the asset itself. Hidden at t <= 0.
 */
export function DrawnCheck(props: { icon: CheckIcon; size: number; t: number; style?: CSSProperties }): JSX.Element | null {
  const maskId = `check-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { icon, t } = props;
  if (t <= 0) return null;
  const drawing = t < 1;
  return (
    <svg
      aria-hidden
      width={props.size}
      height={props.size}
      viewBox={`0 0 ${icon.box} ${icon.box}`}
      style={{ display: 'block', overflow: 'visible', ...props.style }}
    >
      {drawing ? (
        <mask id={maskId} maskUnits="userSpaceOnUse" x={-icon.box} y={-icon.box} width={icon.box * 3} height={icon.box * 3}>
          <path
            d={icon.centerline}
            pathLength={1}
            fill="none"
            stroke="#fff"
            strokeWidth={icon.cover}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="1 1"
            strokeDashoffset={1 - t}
          />
        </mask>
      ) : null}
      <path d={icon.d} fill={icon.fill} mask={drawing ? `url(#${maskId})` : undefined} />
    </svg>
  );
}
