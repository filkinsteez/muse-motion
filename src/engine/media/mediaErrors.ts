/**
 * Media load failures in render mode. 'frame-source' failures (a missing pre-extracted video frame) fail the
 * frame; 'image' failures are reported as warnings.
 */
export type MediaErrorKind = 'frame-source' | 'image';

export interface MediaError {
  kind: MediaErrorKind;
  label: string;
  src: string;
}

const errors: MediaError[] = [];

export function reportMediaError(error: MediaError): void {
  errors.push(error);
}

/** Returns and clears the failures recorded since the last call. */
export function takeMediaErrors(): MediaError[] {
  return errors.splice(0, errors.length);
}
