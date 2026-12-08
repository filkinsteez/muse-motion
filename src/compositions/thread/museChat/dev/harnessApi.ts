export interface MuseChatHarnessInfo {
  source: string;
  lines: number;
  font: string;
  // Clock frames of the Figma states for this conversation.
  states: Record<'typing' | 'sent' | 'reply', number>;
  pending: string[];
}

export interface MuseChatHarnessApi {
  ready: Promise<MuseChatHarnessInfo>;
  setFrame(frame: number): Promise<void>;
}

export type MuseChatHarnessWindow = Window & { __museChatHarness?: MuseChatHarnessApi };
