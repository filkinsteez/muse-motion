export interface SpaceHarnessInfo {
  source: string;
  buildEnd: number;
  font: string;
  pending: string[];
}

export interface SpaceHarnessApi {
  ready: Promise<SpaceHarnessInfo>;
  setFrame(frame: number): Promise<void>;
}

export type SpaceHarnessWindow = Window & { __spaceHarness?: SpaceHarnessApi };
