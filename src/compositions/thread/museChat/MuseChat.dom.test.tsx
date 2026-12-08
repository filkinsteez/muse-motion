import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveLines } from '../../../engine/timeline';
import { FamilyHubSpace } from '../../space/familyHub/FamilyHubSpace';
import { InvoicesSpace } from '../../space/invoices/InvoicesSpace';
import { SkiWeekendSpace } from '../../space/skiWeekend/SkiWeekendSpace';
import { ConversationHistory } from '../ConversationHistory';
import { splitAtWrapBreaks } from './Composer';
import { figmaChatProject } from './dev/figmaChat';
import { MuseChat, type MuseChatProps } from './MuseChat';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(frame: number, overrides: Partial<MuseChatProps> = {}, locale = 'en-US'): HTMLElement {
  const project = figmaChatProject();
  project.locales['ja-JP'] = {
    text: { 'figma-chat-1': '木曜のお迎え、誰が行けるか確認して。', 'figma-chat-2': '了解！' },
    timing: {},
    participants: {},
    strings: {},
  };
  const props: MuseChatProps = {
    lines: resolveLines(project, 'figma-chat', locale, 0, 100000),
    frame,
    fps: 24,
    locale,
    project,
    assetUrl: (path) => '/' + path,
    typeSeconds: 2,
    ...overrides,
  };
  act(() => root.render(<MuseChat {...props} />));
  return container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
}

const q = (el: HTMLElement, sel: string) => el.querySelector<HTMLElement>(sel);
const rows = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('[data-musechat-row]'));

describe('MuseChat', () => {
  // Composer block docked above the tab bar (Figma 54:3475): its bottom margin edge at y 764 of 852.
  const DOCKED = '98px';

  it('opens with an empty composer docked above the tab bar, a blinking caret and no keyboard', () => {
    const screen = render(-12 - 6);
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect(q(screen, '[data-musechat-input]')?.textContent).toBe('Message');
    expect(q(screen, '[data-musechat-caret]')).not.toBeNull();
    expect(q(screen, '[data-musechat-composer]')?.style.bottom).toBe(DOCKED);
    expect(q(screen, '[data-musechat-keyboard]')).toBeNull();
    expect(q(screen, '[data-musechat-tabbar]')).not.toBeNull();
    expect(rows(screen).every((r) => r.style.visibility === 'hidden')).toBe(true);
    expect(q(screen, '[data-musechat-header] p')?.textContent).toBe('Muse');
  });

  it('types the user line into the docked composer with the send button showing', () => {
    const screen = render(11);
    const typed = q(screen, '[data-musechat-input]')!.textContent!;
    expect(typed.length).toBeGreaterThan(5);
    expect("Check who can cover Thursday's early school pickup and update our family hub.".startsWith(typed)).toBe(true);
    expect(q(screen, '[data-musechat-input] [data-musechat-caret]')).not.toBeNull();
    expect(q(screen, '[data-musechat-send]')?.style.display).toBe('block');
    expect(q(screen, '[data-musechat-mic]')?.style.display).toBe('none');
    expect(q(screen, '[data-musechat-composer]')?.style.bottom).toBe(DOCKED);
    expect(q(screen, '[data-musechat-keyboard]')).toBeNull();
  });

  // Timing here: typing 0-48 (typeSeconds 2 at 24 fps), sent at 54; the dev reply lands at 72.
  const FULL = "Check who can cover Thursday's early school pickup and update our family hub.";
  const input = (screen: HTMLElement) => q(screen, '[data-musechat-input]')?.textContent;

  it('sends into a bubble and clears the composer without moving it', () => {
    for (const frame of [24, 48, 53, 54, 60]) {
      expect(q(render(frame), '[data-musechat-composer]')?.style.bottom).toBe(DOCKED);
    }
    expect(input(render(50))).toBe(FULL);
    const screen = render(64);
    expect(input(screen)).toBe('Message');
    expect(q(screen, '[data-musechat-caret]')).toBeNull();
    const [sent, reply] = rows(screen);
    expect(sent?.textContent).toBe(FULL);
    expect(sent?.style.visibility).toBe('');
    expect(reply?.style.visibility).toBe('hidden');
  });

  it('takes its typing and send-pause times from props', () => {
    // 2.5 s of typing ends at 60 and sends at 66.
    const slow = render(55, { typeSeconds: 2.5 });
    expect(input(slow)!.length).toBeLessThan(FULL.length);
    expect(FULL.startsWith(input(slow)!)).toBe(true);
    expect(input(render(70, { typeSeconds: 2.5 }))).toBe('Message');
    expect(rows(render(70, { typeSeconds: 2.5 }))[0]!.style.visibility).toBe('');
    // A 1 s pause holds the finished text in the composer until 48 + 24 = 72.
    expect(input(render(70, { sendPauseSeconds: 1 }))).toBe(FULL);
    expect(rows(render(70, { sendPauseSeconds: 1 }))[0]!.style.visibility).toBe('hidden');
    expect(input(render(74, { sendPauseSeconds: 1 }))).toBe('Message');
  });

  it('sends the opening untyped at its inFrame when typeSeconds is 0', () => {
    const before = render(-5, { typeSeconds: 0 });
    expect(input(before)).toBe('Message');
    expect(q(before, '[data-musechat-caret]')).toBeNull();
    expect(rows(before)[0]!.style.visibility).toBe('hidden');
    const at = render(0, { typeSeconds: 0 });
    expect(input(at)).toBe('Message');
    expect(rows(at)[0]!.style.visibility).toBe('');
    expect(rows(at)[0]!.textContent).toBe(FULL);
  });

  it('can type over the Figma keyboard, which slides away on send', () => {
    const typing = render(11, { showKeyboard: true });
    expect(q(typing, '[data-musechat-keyboard]')?.style.top).toBe('515px');
    expect(q(typing, '[data-musechat-composer]')?.style.bottom).toBe('347px');
    const sent = render(70, { showKeyboard: true });
    expect(q(sent, '[data-musechat-keyboard]')?.style.visibility).toBe('hidden');
    expect(q(sent, '[data-musechat-composer]')?.style.bottom).toBe(DOCKED);
  });

  it('shows the Muse reply from the line data at its inFrame', () => {
    expect(rows(render(70))[1]!.style.visibility).toBe('hidden');
    const screen = render(90);
    const reply = rows(screen)[1]!;
    expect(reply.dataset.musechatRow).toBe('agent');
    expect(reply.textContent).toBe('On it!');
    expect(reply.style.opacity).toBe('1');
  });

  it('localizes the typed line, replies and composer placeholder', () => {
    const typing = render(50, {}, 'ja-JP');
    expect(q(typing, '[data-musechat-input]')?.textContent).toBe('木曜のお迎え、誰が行けるか確認して。');
    const replied = render(90, {}, 'ja-JP');
    expect(q(replied, '[data-musechat-input]')?.textContent).toBe('メッセージ');
    expect(rows(replied).map((r) => r.textContent)).toEqual(['木曜のお迎え、誰が行けるか確認して。', '了解！']);
    expect(replied.getAttribute('lang')).toBe('ja-JP');
  });

  it('can hold the key highlight off for Figma comparisons', () => {
    // Frame 0 types the "C".
    expect(render(0, { showKeyboard: true }).querySelector('[data-musechat-keyboard] > div')).not.toBeNull();
    expect(render(0, { showKeyboard: true, keyPress: false }).querySelector('[data-musechat-keyboard] > div')).toBeNull();
  });

  it('uses auto font-smoothing across all live phone screens so Phone3D matrix3d never triggers macOS CoreText stroke-weight flashing', () => {
    const project = figmaChatProject();
    const lines = resolveLines(project, 'figma-chat', 'en-US', 0, 100000);
    const common = { frame: 24, fps: 24, locale: 'en-US', project, assetUrl: (p: string) => '/' + p };
    const markups = [
      renderToStaticMarkup(<MuseChat {...common} lines={lines} typeSeconds={2} />),
      renderToStaticMarkup(<ConversationHistory {...common} lines={lines} variant="agent-agent" showPlaceholderLabel={false} />),
      renderToStaticMarkup(<FamilyHubSpace {...common} showPlaceholderLabel={false} />),
      renderToStaticMarkup(<InvoicesSpace {...common} showPlaceholderLabel={false} />),
      renderToStaticMarkup(<SkiWeekendSpace {...common} showPlaceholderLabel={false} />),
    ];
    for (const html of markups) {
      expect(html).toContain('-webkit-font-smoothing:auto');
      expect(html).not.toContain('-webkit-font-smoothing:antialiased');
    }
  });

  it('locks discrete composer text and send-clear state across 180-degree motion-blur sub-frames', () => {
    // Mid-typing frame 11: all 7 sub-frames in [10.786, 11.214] must show identical typed text (no ghost characters or double carets).
    const center = input(render(11));
    for (const dt of [-0.2143, -0.1429, -0.0714, 0, 0.0714, 0.1429, 0.2143]) {
      expect(input(render(11 + dt))).toBe(center);
    }
    // Send frame 54 (typeSeconds 2 = 48 f + sendPause 0.25 = 6 f): all sub-frames in [53.786, 54.214] must show the cleared composer
    // rather than double-exposing the typed message on top of the "Message" placeholder.
    for (const dt of [-0.2143, -0.0714, 0, 0.0714, 0.2143]) {
      const sent = render(54 + dt);
      expect(input(sent)).toBe('Message');
      expect(q(sent, '[data-musechat-send]')?.style.display).toBe('none');
      expect(q(sent, '[data-musechat-mic]')?.style.display).toBe('block');
    }
    // Frame 53 (just before send): all sub-frames must keep the full typed message intact.
    for (const dt of [-0.2143, 0, 0.2143]) {
      expect(input(render(53 + dt))).toBe(FULL);
    }
  });

  it('splits partial typed text at pre-measured wrap boundaries without flashing words across lines', () => {
    const breaks = [31, 66];
    expect(splitAtWrapBreaks("Check who can cover Thursday's ", breaks)).toEqual(["Check who can cover Thursday's "]);
    expect(splitAtWrapBreaks("Check who can cover Thursday's e", breaks)).toEqual(["Check who can cover Thursday's ", 'e']);
    expect(splitAtWrapBreaks("Check who can cover Thursday's early school pickup and update our ", breaks)).toEqual([
      "Check who can cover Thursday's ",
      'early school pickup and update our ',
    ]);
    expect(splitAtWrapBreaks("Check who can cover Thursday's early school pickup and update our f", breaks)).toEqual([
      "Check who can cover Thursday's ",
      'early school pickup and update our ',
      'f',
    ]);
  });
});
