export interface HarnessInfo {
  source: string;
  lines: number;
  variant: 'agent-agent' | 'agent-user';
  font: string;
  pending: string[];
}

export interface HarnessApi {
  ready: Promise<HarnessInfo>;
  setFrame(frame: number): Promise<void>;
}

export type HarnessWindow = Window & { __threadHarness?: HarnessApi };
