import { useRef, type CSSProperties, type JSX } from 'react';
import { useImageReady } from '../../engine/media/useImageReady';
import { useHoldsReadiness } from './readiness';

export function ReadyImage(props: {
  src: string;
  style?: CSSProperties;
  alt?: string;
  onError?: () => void;
  onLoad?: () => void;
}): JSX.Element {
  const ref = useRef<HTMLImageElement>(null);
  useImageReady(ref, props.src, `thread image ${props.src}`, useHoldsReadiness());
  return (
    <img
      ref={ref}
      src={props.src}
      alt={props.alt ?? ''}
      draggable={false}
      style={props.style}
      onError={props.onError}
      onLoad={props.onLoad}
    />
  );
}
