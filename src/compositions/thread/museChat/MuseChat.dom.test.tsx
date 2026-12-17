import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveLines } from '../../../engine/timeline';
import { FamilyHubSpace } from '../../space/familyHub/FamilyHubSpace';
import { InvoicesSpace } from '../../space/invoices/InvoicesSpace';
import { SkiLiftTicketsSpace } from '../../space/skiLiftTickets/SkiLiftTicketsSpace';
import { SkiWeekendSpace } from '../../space/skiWeekend/SkiWeekendSpace';
import { ConversationHistory } from '../ConversationHistory';
import { splitAtWrapBreaks } from './Composer';
import { figmaChatProject } from './dev/figmaChat';
import { EYEBROW_ROW_HEIGHT, TYPING_ROW_HEIGHT } from './Messages';
import { MuseChat, type MuseChatProps } from './MuseChat';
import { COMPOSER, COMPOSER_BOTTOM, LINE_HEIGHT, MUSE_CHAT_ASSETS, SCREEN, SLOT } from './tokens';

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

  it('matches Muse reply bubble color to the Muse participant color, renders human bubbles neutral gray with avatar, renders Figma 145:2314 eyebrows, and uses genuine iOS thumbs-up PNG', () => {
    const project = figmaChatProject();
    project.assets.push(
      { id: 'person-sara', kind: 'avatar', path: 'assets/avatars/pickup-person-maya.png', width: 512, height: 512, source: { type: 'generated' } },
      { id: 'person-ed', kind: 'avatar', path: 'assets/avatars/pickup-person-dan.png', width: 512, height: 512, source: { type: 'generated' } },
    );
    project.participants = project.participants.map((p) => {
      if (p.id === 'you') return { ...p, avatar: 'person-sara' };
      if (p.id === 'muse') return { ...p, color: { bubbleFill: '#F3D9DF', bubbleText: '#350B14', label: '#7D182B' } };
      return p;
    });
    project.conversations[0]!.lines = [
      { id: 'u1', speaker: 'you', text: 'Plan date night with Ed.', inFrame: 0 },
      {
        id: 'a1',
        speaker: 'muse',
        text: 'On it!',
        inFrame: 72,
        eyebrow: { text: 'Date night with Ed', highlight: 'Ed', avatar: 'person-ed' },
      },
      { id: 'u2', speaker: 'you', text: '👍', inFrame: 80 },
    ];
    const lines = resolveLines(project, 'figma-chat', 'en-US', 0, 100000);
    act(() =>
      root.render(
        <MuseChat
          lines={lines}
          frame={100}
          fps={24}
          locale="en-US"
          project={project}
          assetUrl={(p) => '/' + p}
          typeSeconds={2}
        />,
      ),
    );
    const screen = container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
    const allRows = rows(screen);
    const userBubble = allRows[0]!.querySelector<HTMLElement>('[data-musechat-bubble="user"]')!;
    expect(userBubble.style.background).toBe('rgb(233, 234, 235)');
    expect(allRows[0]!.querySelector('img')?.getAttribute('src')).toBe('/assets/avatars/pickup-person-maya.png');

    const agentBubble = allRows[1]!.querySelector<HTMLElement>('[data-musechat-bubble="agent"]')!;
    expect(agentBubble.style.background).toBe('rgb(243, 217, 223)');
    expect((agentBubble.querySelector('p') as HTMLElement).style.color).toBe('rgb(53, 11, 20)');
    const eyebrow = allRows[1]!.querySelector<HTMLElement>('[data-musechat-eyebrow]')!;
    expect(eyebrow.textContent).toBe('Date night with Ed');
    expect(eyebrow.querySelector('img')?.getAttribute('src')).toBe('/assets/avatars/pickup-person-dan.png');

    const thumbsRow = allRows[2]!;
    const thumbsImg = thumbsRow.querySelector<HTMLImageElement>('[data-musechat-ios-emoji="thumbs-up"] img');
    expect(thumbsImg?.getAttribute('src')).toBe('/' + MUSE_CHAT_ASSETS.thumbsUpIos);
    expect(thumbsRow.querySelector('svg')).toBeNull();
    expect(thumbsRow.textContent).toBe('👍');
  });

  it('reserves TYPING_ROW_HEIGHT + EYEBROW_ROW_HEIGHT for an agent typing row with an eyebrow so the bubble clears the slot bottom', () => {
    const project = figmaChatProject();
    project.conversations[0]!.lines = [
      { id: 'u1', speaker: 'you', text: 'Plan date night with Ed.', inFrame: 0, typing: true },
      {
        id: 'a1',
        speaker: 'muse',
        text: 'On it!',
        inFrame: 80,
        typing: true,
        eyebrow: { text: 'Date night with Ed', highlight: 'Ed', initial: 'E' },
      },
    ];
    const lines = resolveLines(project, 'figma-chat', 'en-US', 0, 100000);
    // typeSeconds 1.5 (36f) + sendPause 0.25 (6f) -> send at 42; agent typing starts at 80 - 16 = 64, settled by 72, reveals at 80.
    const renderTyping = (showEyebrow: boolean) => {
      act(() =>
        root.render(
          <MuseChat
            lines={lines}
            frame={74}
            fps={24}
            locale="en-US"
            project={project}
            assetUrl={(p) => '/' + p}
            typeSeconds={1.5}
            sendPauseSeconds={0.25}
            showChatAvatars={false}
            showEyebrow={showEyebrow}
            showEyebrowAvatar={false}
          />,
        ),
      );
      return container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
    };
    const translateYOf = (el: HTMLElement) => {
      const m = /translateY\(([-\d.]+)px\)/.exec(el.style.transform);
      expect(m).not.toBeNull();
      return Number(m![1]);
    };

    const withEyebrow = renderTyping(true);
    const slotHeight = parseFloat(q(withEyebrow, '[data-musechat-slot]')!.style.height);
    const typingRowWithEyebrow = rows(withEyebrow)[1]!;
    expect(typingRowWithEyebrow.querySelector('[data-musechat-eyebrow]')).not.toBeNull();
    const yWithEyebrow = translateYOf(typingRowWithEyebrow);
    const renderedTypingHeight = TYPING_ROW_HEIGHT + EYEBROW_ROW_HEIGHT;
    expect(yWithEyebrow + renderedTypingHeight).toBe(slotHeight - SLOT.paddingBottom);

    const withoutEyebrow = renderTyping(false);
    const typingRowWithoutEyebrow = rows(withoutEyebrow)[1]!;
    expect(typingRowWithoutEyebrow.querySelector('[data-musechat-eyebrow]')).toBeNull();
    const yWithoutEyebrow = translateYOf(typingRowWithoutEyebrow);
    expect(yWithoutEyebrow + TYPING_ROW_HEIGHT).toBe(slotHeight - SLOT.paddingBottom);
    expect(yWithoutEyebrow - yWithEyebrow).toBe(EYEBROW_ROW_HEIGHT);
  });

  it('supports showChatAvatars, showEyebrow, showEyebrowAvatar, and eyebrow.initial monogram badges', () => {
    const project = figmaChatProject();
    project.assets.push(
      { id: 'person-sara', kind: 'avatar', path: 'assets/avatars/pickup-person-maya.png', width: 512, height: 512, source: { type: 'generated' } },
      { id: 'person-dan', kind: 'avatar', path: 'assets/avatars/pickup-person-dan.png', width: 512, height: 512, source: { type: 'generated' } },
    );
    project.participants = project.participants.map((p) => (p.id === 'you' ? { ...p, avatar: 'person-sara' } : p));
    project.conversations[0]!.lines = [
      { id: 'u1', speaker: 'you', text: 'Can Dan get the kids?', inFrame: 0 },
      {
        id: 'a1',
        speaker: 'muse',
        text: 'Dan is on it!',
        inFrame: 72,
        eyebrow: { text: 'School pick-up with Dan', highlight: 'Dan', avatar: 'person-dan', initial: 'D' },
      },
      {
        id: 'a2',
        speaker: 'muse',
        text: 'Calendar updated.',
        inFrame: 80,
        eyebrow: { text: 'Family calendar', initial: 'D' },
      },
    ];
    const lines = resolveLines(project, 'figma-chat', 'en-US', 0, 100000);
    const renderChat = (extra: Partial<MuseChatProps>) => {
      act(() =>
        root.render(
          <MuseChat
            lines={lines}
            frame={100}
            fps={24}
            locale="en-US"
            project={project}
            assetUrl={(p) => '/' + p}
            typeSeconds={2}
            {...extra}
          />,
        ),
      );
      return container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
    };

    // 1. showChatAvatars: false removes 28px avatars from BOTH user and agent rows while keeping Header Muse avatar intact
    const noAvatars = renderChat({ showChatAvatars: false });
    const noAvatarRows = rows(noAvatars);
    expect(noAvatarRows[0]!.querySelector('img')).toBeNull();
    // Agent row a2 has eyebrow.initial without photo avatar, so zero <img> anywhere in row a2
    expect(noAvatarRows[2]!.querySelector('img')).toBeNull();
    // Agent row a1 only has the 16px eyebrow image (not the 28px agent avatar)
    expect(noAvatarRows[1]!.querySelectorAll('img')).toHaveLength(1);
    expect(noAvatarRows[1]!.querySelector('[data-musechat-eyebrow] img')?.getAttribute('src')).toBe('/assets/avatars/pickup-person-dan.png');
    // Header still shows Muse avatar
    expect(q(noAvatars, '[data-musechat-header] img')).not.toBeNull();

    // 2. showEyebrowAvatar: false swaps eyebrow photo for crisp 16px circular initial monogram with zero <img>
    const monogramOnly = renderChat({ showChatAvatars: false, showEyebrowAvatar: false });
    const monoRows = rows(monogramOnly);
    expect(monoRows[0]!.querySelector('img')).toBeNull();
    expect(monoRows[1]!.querySelector('img')).toBeNull();
    expect(monoRows[2]!.querySelector('img')).toBeNull();
    const monoBadge1 = monoRows[1]!.querySelector<HTMLElement>('[data-musechat-eyebrow-initial]');
    expect(monoBadge1).not.toBeNull();
    expect(monoBadge1?.textContent).toBe('D');
    expect(monoBadge1?.style.width).toBe('16px');
    expect(monoBadge1?.style.height).toBe('16px');
    expect(monoBadge1?.style.borderRadius).toBe('9999px');
    const monoBadge2 = monoRows[2]!.querySelector<HTMLElement>('[data-musechat-eyebrow-initial]');
    expect(monoBadge2?.textContent).toBe('D');

    // 3. Default showEyebrowAvatar: true with eyebrow.initial and no photo avatar still renders the monogram badge
    const defaultMixed = renderChat({});
    const mixedRows = rows(defaultMixed);
    expect(mixedRows[1]!.querySelector('[data-musechat-eyebrow] img')?.getAttribute('src')).toBe('/assets/avatars/pickup-person-dan.png');
    expect(mixedRows[2]!.querySelector('[data-musechat-eyebrow] img')).toBeNull();
    expect(mixedRows[2]!.querySelector('[data-musechat-eyebrow-initial]')?.textContent).toBe('D');

    // 4. showEyebrow: false hides the eyebrow completely
    const noEyebrow = renderChat({ showEyebrow: false });
    expect(noEyebrow.querySelectorAll('[data-musechat-eyebrow]')).toHaveLength(0);
  });

  it('omits duplicate eyebrows on follow-up Muse messages in the same thread while preserving the first and distinct topics', () => {
    const project = figmaChatProject();
    project.conversations[0]!.lines = [
      { id: 'ctx-u1', speaker: 'you', text: 'Hey Muse, help me plan a weekly date night with Ed.', inFrame: -100 },
      {
        id: 'ctx-a1',
        speaker: 'muse',
        text: 'On it!',
        inFrame: -90,
        eyebrow: { text: 'Date night with Ed', highlight: 'Ed', initial: 'E' },
      },
      {
        id: 'a2',
        speaker: 'muse',
        text: 'Weds, 7pm, you and Ed. Ella’s Cafe this week. On both of your calendars.',
        inFrame: 40,
        typing: true,
        eyebrow: { text: 'Date night with Ed', highlight: 'Ed', initial: 'E' },
      },
      {
        id: 'a3',
        speaker: 'muse',
        text: 'Reminder set for 6pm.',
        inFrame: 70,
        eyebrow: { text: '  date night with ed  ', initial: 'E' },
      },
      {
        id: 'a4',
        speaker: 'muse',
        text: 'Babysitter request sent.',
        inFrame: 85,
        eyebrow: { text: 'Babysitter with Chloe', highlight: 'Chloe', initial: 'C' },
      },
    ];
    const lines = resolveLines(project, 'figma-chat', 'en-US', 0, 100000);
    const renderAt = (frame: number) => {
      act(() =>
        root.render(
          <MuseChat
            lines={lines}
            frame={frame}
            fps={24}
            locale="en-US"
            project={project}
            assetUrl={(p) => '/' + p}
            typeSeconds={0}
            showChatAvatars={false}
            showEyebrowAvatar={false}
          />,
        ),
      );
      return container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
    };

    // While a2 is typing (starts at 40 - 16 = 24, settled by 32), its duplicate eyebrow is suppressed so it uses TYPING_ROW_HEIGHT.
    const whileTyping = renderAt(34);
    const slotHeight = parseFloat(q(whileTyping, '[data-musechat-slot]')!.style.height);
    const typingFollowUp = rows(whileTyping)[2]!;
    expect(typingFollowUp.querySelector('[data-musechat-eyebrow]')).toBeNull();
    const match = /translateY\(([-\d.]+)px\)/.exec(typingFollowUp.style.transform);
    expect(match).not.toBeNull();
    expect(Number(match![1]) + TYPING_ROW_HEIGHT).toBe(slotHeight - SLOT.paddingBottom);

    // Once all rows have landed: only the opening context Muse line and the distinct-topic line render eyebrows.
    const settled = renderAt(120);
    const allRows = rows(settled);
    expect(allRows[1]!.querySelector('[data-musechat-eyebrow] p')?.textContent).toBe('Date night with Ed');
    expect(allRows[1]!.querySelector('[data-musechat-eyebrow-initial]')?.textContent).toBe('E');
    expect(allRows[2]!.querySelector('[data-musechat-eyebrow]')).toBeNull();
    expect(allRows[3]!.querySelector('[data-musechat-eyebrow]')).toBeNull();
    expect(allRows[4]!.querySelector('[data-musechat-eyebrow] p')?.textContent).toBe('Babysitter with Chloe');
    expect(allRows[4]!.querySelector('[data-musechat-eyebrow-initial]')?.textContent).toBe('C');
    expect(settled.querySelectorAll('[data-musechat-eyebrow]')).toHaveLength(2);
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
      renderToStaticMarkup(<SkiLiftTicketsSpace {...common} showPlaceholderLabel={false} />),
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

  it('supports proactive agent-first chats where a later user reply types into the composer and sends', () => {
    const project = figmaChatProject();
    const conv = project.conversations[0]!;
    conv.lines = [
      { id: 'a1', speaker: 'muse', text: 'Paul skis Fri–Sun. Want me to grab lift tickets?', inFrame: 0 },
      { id: 'u1', speaker: 'you', text: 'Yes, book both passes!', inFrame: 20, typing: true },
      { id: 'a2', speaker: 'muse', text: 'Ready to confirm.', inFrame: 80 },
    ];
    const lines = resolveLines(project, conv.id, 'en-US', 0, 100000);
    const renderAt = (frame: number) => {
      act(() =>
        root.render(
          <MuseChat
            lines={lines}
            frame={frame}
            fps={24}
            locale="en-US"
            project={project}
            assetUrl={(p) => '/' + p}
            typeSeconds={1}
            sendPauseSeconds={0.25}
          />,
        ),
      );
      return container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
    };

    // Before user reply typing starts (f10): agent message visible, composer unfocused (no caret, placeholder shown).
    const before = renderAt(10);
    expect(input(before)).toBe('Message');
    expect(q(before, '[data-musechat-caret]')).toBeNull();
    expect(rows(before)[0]!.style.visibility).toBe('');
    expect(rows(before)[1]!.style.visibility).toBe('hidden');

    // Mid-typing (f32: 20..44 typing, send at 50): composer focused with partial typed text.
    const mid = renderAt(32);
    const typed = input(mid)!;
    expect(typed.length).toBeGreaterThan(3);
    expect('Yes, book both passes!'.startsWith(typed)).toBe(true);
    expect(q(mid, '[data-musechat-caret]')).not.toBeNull();
    expect(rows(mid)[1]!.style.visibility).toBe('hidden');

    // After send (f55): composer cleared, user bubble sent, second agent still hidden until f80.
    const sent = renderAt(55);
    expect(input(sent)).toBe('Message');
    expect(q(sent, '[data-musechat-caret]')).toBeNull();
    expect(rows(sent)[1]!.style.visibility).toBe('');
    expect(rows(sent)[1]!.textContent).toBe('Yes, book both passes!');
    expect(rows(sent)[2]!.style.visibility).toBe('hidden');
  });

  it('supports per-phone owner perspective in MuseChat and ConversationHistory for dual-phone chats', () => {
    const project = figmaChatProject();
    project.participants = [
      {
        id: 'sara',
        kind: 'user',
        displayName: 'Sara',
        ownerLabel: 'You',
        color: { bubbleFill: '#fff', bubbleText: '#111', label: '#111' },
        sceneAnchors: {},
      },
      {
        id: 'muse-sara',
        kind: 'agent',
        displayName: 'Jollybot',
        ownerLabel: "Sara's Muse",
        isOwnMuse: true,
        color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' },
        sceneAnchors: {},
      },
      {
        id: 'ed',
        kind: 'user',
        displayName: 'Ed',
        ownerLabel: 'Ed',
        color: { bubbleFill: '#fff', bubbleText: '#111', label: '#111' },
        sceneAnchors: {},
      },
      {
        id: 'muse-ed',
        kind: 'agent',
        displayName: 'Nomos',
        ownerLabel: "Ed's Muse",
        color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' },
        sceneAnchors: {},
      },
    ];
    project.conversations = [
      {
        id: 'sara-chat',
        variant: 'agent-user',
        participants: ['sara', 'muse-sara'],
        lines: [
          { id: 's1', speaker: 'sara', text: 'Can Ed cover pickup?', inFrame: 0 },
          { id: 's2', speaker: 'muse-sara', text: 'Checking with Nomos!', inFrame: 72 },
        ],
      },
      {
        id: 'ed-chat',
        variant: 'agent-user',
        participants: ['ed', 'muse-ed'],
        lines: [
          { id: 'e1', speaker: 'muse-ed', text: 'Sara asked about pickup.', inFrame: 0 },
          { id: 'e2', speaker: 'ed', text: 'Sure, I can grab it!', inFrame: 20, typing: true },
        ],
      },
      {
        id: 'muse-sync',
        variant: 'agent-agent',
        participants: ['muse-sara', 'muse-ed'],
        lines: [
          { id: 'm1', speaker: 'muse-sara', text: 'Can Ed cover pickup?', inFrame: 0 },
          { id: 'm2', speaker: 'muse-ed', text: 'Yes, Ed is on it.', inFrame: 20 },
        ],
      },
    ];

    // Phone A (owner: sara): header resolves paired agent Jollybot; Sara on right, Jollybot on left
    const saraLines = resolveLines(project, 'sara-chat', 'en-US', 0, 100000);
    act(() =>
      root.render(
        <MuseChat
          lines={saraLines}
          frame={90}
          fps={24}
          locale="en-US"
          project={project}
          owner="sara"
          conversationParticipants={['sara', 'muse-sara']}
          assetUrl={(p) => '/' + p}
          typeSeconds={1}
        />,
      ),
    );
    const phoneA = container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
    expect(q(phoneA, '[data-musechat-header] p')?.textContent).toBe('Jollybot');
    expect(rows(phoneA).map((r) => r.dataset.musechatRow)).toEqual(['user', 'agent']);

    // Phone B (owner: ed): header resolves paired agent Nomos; Nomos on left, Ed types & renders on right
    const edLines = resolveLines(project, 'ed-chat', 'en-US', 0, 100000);
    act(() =>
      root.render(
        <MuseChat
          lines={edLines}
          frame={70}
          fps={24}
          locale="en-US"
          project={project}
          owner="ed"
          conversationParticipants={['ed', 'muse-ed']}
          assetUrl={(p) => '/' + p}
          typeSeconds={1}
        />,
      ),
    );
    const phoneB = container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
    expect(q(phoneB, '[data-musechat-header] p')?.textContent).toBe('Nomos');
    expect(rows(phoneB).map((r) => r.dataset.musechatRow)).toEqual(['agent', 'user']);

    // ConversationHistory with owner="ed" highlights Nomos (Ed's Muse) with StarBadge instead of Jollybot
    const syncLines = resolveLines(project, 'muse-sync', 'en-US', 0, 100000);
    const htmlEd = renderToStaticMarkup(
      <ConversationHistory
        lines={syncLines}
        frame={100}
        fps={24}
        locale="en-US"
        variant="agent-agent"
        owner="ed"
        project={project}
        assetUrl={(p) => '/' + p}
        showPlaceholderLabel={false}
      />,
    );
    expect(htmlEd).toContain('data-thread-row="m2" data-own-muse="true"');
    expect(htmlEd).not.toContain('data-thread-row="m1" data-own-muse="true"');

    // Without owner, falls back to speaker.isOwnMuse (Jollybot)
    const htmlDefault = renderToStaticMarkup(
      <ConversationHistory
        lines={syncLines}
        frame={100}
        fps={24}
        locale="en-US"
        variant="agent-agent"
        project={project}
        assetUrl={(p) => '/' + p}
        showPlaceholderLabel={false}
      />,
    );
    expect(htmlDefault).toContain('data-thread-row="m1" data-own-muse="true"');
    expect(htmlDefault).not.toContain('data-thread-row="m2" data-own-muse="true"');
  });

  it('pushes existing messages upward smoothly when typed composer text wraps to 2 lines, maintaining a clean gap with zero overlap', () => {
    const prompt = 'Ask Paul when he wants to ski, and book the passes.';
    const wrapIdx = prompt.indexOf('book');
    const origGetClientRects = Range.prototype.getClientRects;
    // Simulate real Chromium line wrapping at "book" (line 1 at top=0, line 2 at top=22).
    Range.prototype.getClientRects = function (this: Range): DOMRectList {
      const start = this.startOffset;
      const line = start >= wrapIdx ? 1 : 0;
      const col = line === 0 ? start : start - wrapIdx;
      const rect = {
        left: col * 8,
        right: (col + 1) * 8,
        top: line * LINE_HEIGHT,
        bottom: (line + 1) * LINE_HEIGHT,
        width: 8,
        height: LINE_HEIGHT,
        x: col * 8,
        y: line * LINE_HEIGHT,
        toJSON: () => ({}),
      } as DOMRect;
      const list = [rect] as unknown as DOMRectList;
      (list as unknown as { item: (i: number) => DOMRect | null }).item = (i: number) => list[i] ?? null;
      return list;
    };

    try {
      const project = figmaChatProject();
      const conv = project.conversations[0]!;
      conv.lines = [
        {
          id: 'ski-req-1',
          speaker: 'muse',
          text: 'Heads up—you haven’t booked lift tickets for the ski trip this weekend.',
          inFrame: 0,
        },
        {
          id: 'ski-req-2',
          speaker: 'you',
          text: prompt,
          inFrame: 32,
          typing: true,
        },
      ];
      const lines = resolveLines(project, conv.id, 'en-US', 0, 100000);
      const renderAt = (frame: number) => {
        act(() =>
          root.render(
            <MuseChat
              lines={lines}
              frame={frame}
              fps={24}
              locale="en-US"
              project={project}
              assetUrl={(p) => '/' + p}
              typeSeconds={1.5}
              sendPauseSeconds={0.25}
              typeVariation={1}
              showChatAvatars={false}
              showEyebrow={false}
            />,
          ),
        );
        return container.querySelector('[data-thread-screen="museChat"]') as HTMLElement;
      };

      const translateYOf = (el: HTMLElement) => {
        const m = /translateY\(([-\d.]+)px\)/.exec(el.style.transform);
        expect(m).not.toBeNull();
        return Number(m![1]);
      };

      // In jsdom offsetHeight is 0, so row 0's bottom edge in screen coordinates is SLOT.top + translateYOf(row0).
      const metricsAt = (frame: number) => {
        const screen = renderAt(frame);
        const composer = q(screen, '[data-musechat-composer]')!;
        const slot = q(screen, '[data-musechat-slot]')!;
        const msgRow = rows(screen)[0]!;
        const composerBottomCss = parseFloat(composer.style.bottom);
        const composerHeight = parseFloat(composer.style.height);
        const composerTopScreen = SCREEN.height - composerBottomCss - composerHeight;
        const msgBottomScreen = SLOT.top + translateYOf(msgRow);
        return {
          text: input(screen)!,
          composerHeight,
          composerTopScreen,
          slotHeight: parseFloat(slot.style.height),
          msgBottomScreen,
          gap: composerTopScreen - msgBottomScreen,
        };
      };

      const expectedGap = COMPOSER.marginY + SLOT.paddingBottom; // 20px

      // Frame 45: still on line 1 ("Ask Paul when...").
      const oneLine = metricsAt(45);
      expect(oneLine.text.length).toBeLessThanOrEqual(wrapIdx);
      expect(oneLine.composerHeight).toBe(COMPOSER.height);
      expect(oneLine.gap).toBeCloseTo(expectedGap, 5);
      expect(oneLine.composerTopScreen).toBe(COMPOSER_BOTTOM.rest - COMPOSER.marginY - COMPOSER.height);

      // Find the exact first frame that wraps onto line 2 and verify smooth push-up with constant 20px gap on every frame.
      let wrapFrame = -1;
      for (let f = 45; f < 74; f++) {
        if (metricsAt(f).text.length > wrapIdx) {
          wrapFrame = f;
          break;
        }
      }
      expect(wrapFrame).toBeGreaterThan(45);
      expect(wrapFrame).toBeLessThan(68);

      let prevBottom = oneLine.msgBottomScreen;
      for (let f = wrapFrame; f <= wrapFrame + 5; f++) {
        const m = metricsAt(f);
        expect(m.msgBottomScreen).toBeLessThan(prevBottom);
        expect(m.gap).toBeCloseTo(expectedGap, 5);
        prevBottom = m.msgBottomScreen;
      }

      // Settled 2-line hold (frame 73, just before send at 74): shifted up by exact LINE_HEIGHT (22px), zero overlap.
      const twoLineSettled = metricsAt(73);
      expect(twoLineSettled.text).toBe(prompt);
      expect(twoLineSettled.composerHeight).toBe(COMPOSER.height + LINE_HEIGHT);
      expect(oneLine.msgBottomScreen - twoLineSettled.msgBottomScreen).toBeCloseTo(LINE_HEIGHT, 5);
      expect(oneLine.slotHeight - twoLineSettled.slotHeight).toBeCloseTo(LINE_HEIGHT, 5);
      expect(twoLineSettled.gap).toBeCloseTo(expectedGap, 5);

      // After send settles (frame 82): composer cleanly returned to single-line height (44px).
      const afterSend = metricsAt(82);
      expect(afterSend.text).toBe('Message');
      expect(afterSend.composerHeight).toBe(COMPOSER.height);
    } finally {
      Range.prototype.getClientRects = origGetClientRects;
    }
  });
});
