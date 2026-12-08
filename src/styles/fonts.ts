import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-jp';
import type { FontStatus } from '../engine/contracts';
import { continueRender, delayRender } from '../engine/readiness';
import { FONT_FAMILIES, OPTIMISTIC_FONT_URL } from './text';

export { OPTIMISTIC_FONT_URL };

// The repo copy wins so renders are reproducible; local() covers machines that only have the font installed
// (the installed file's internal family name is "Optimistic AI VF App").
const OPTIMISTIC_SRC = [
  `url("${OPTIMISTIC_FONT_URL}") format("truetype")`,
  'local("Optimistic AI VF App")',
  'local("OptimisticAIVFApp-Regular")',
  'local("Optimistic AI VF")',
].join(', ');

const DEFAULT_TIMEOUT_MS = 8000;

// Always requested so the Latin subsets and the kana/punctuation subsets of Noto Sans JP are ready.
const BASE_SAMPLE =
  'AaBbGgQq0123456789.,:;!?\'"’…—–-@&%' +
  'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽぁぃぅぇぉっゃゅょ' +
  'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポァィゥェォッャュョー' +
  '、。「」『』（）・！？：〜…';

export interface LoadFontsOptions {
  /** Extra characters to load up front, e.g. localeSampleText(project, locale) from engine/locale. */
  text?: string;
  /** Overall budget; a missing or slow font never blocks longer than this. */
  timeoutMs?: number;
}

const registrations = new WeakMap<FontFaceSet, Promise<void>>();

function normalizeFamily(family: string): string {
  return family.replace(/^["']|["']$/g, '').trim();
}

function hasFace(fonts: FontFaceSet, family: string): boolean {
  for (const face of fonts) if (normalizeFamily(face.family) === family) return true;
  return false;
}

/** Adds the Optimistic face before loading so FontFaceSet loading events fire; drops it again if every source fails. */
function registerOptimistic(fonts: FontFaceSet): Promise<void> {
  const existing = registrations.get(fonts);
  if (existing) return existing;
  const registration = (async () => {
    if (typeof FontFace === 'undefined' || hasFace(fonts, FONT_FAMILIES.optimistic)) return;
    const face = new FontFace(FONT_FAMILIES.optimistic, OPTIMISTIC_SRC, { weight: '300 800', style: 'normal', display: 'block' });
    fonts.add(face);
    try {
      await face.load();
    } catch {
      fonts.delete(face);
    }
  })();
  registrations.set(fonts, registration);
  return registration;
}

function withDeadline<T>(promise: Promise<T>, deadline: number, fallback: T): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return Promise.resolve(fallback);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), remaining);
  });
  return Promise.race([promise.catch(() => fallback), timeout]).finally(() => clearTimeout(timer));
}

async function loadFamily(fonts: FontFaceSet, family: string, text: string, deadline: number): Promise<FontStatus> {
  const faces = await withDeadline<FontFace[]>(fonts.load(`16px "${family}"`, text), deadline, []);
  return { family, loaded: faces.length > 0 };
}

/**
 * Registers Optimistic AI VF (when its file or a local install exists), loads the fontsource families, and
 * resolves once document.fonts settles. Never rejects; a family that is missing or misses the deadline
 * reports `loaded: false`. Holds a readiness handle so render-mode captures wait for it.
 */
export async function loadFonts(opts: LoadFontsOptions = {}): Promise<FontStatus[]> {
  const families = [FONT_FAMILIES.optimistic, FONT_FAMILIES.inter, FONT_FAMILIES.notoSansJp];
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts) return families.map((family) => ({ family, loaded: false }));

  const deadline = Date.now() + (opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const handle = delayRender('fonts');
  try {
    await withDeadline(registerOptimistic(fonts), deadline, undefined);
    const text = BASE_SAMPLE + (opts.text ?? '');
    const statuses = await Promise.all(families.map((family) => loadFamily(fonts, family, text, deadline)));
    await withDeadline(fonts.ready.then(() => undefined), deadline, undefined);
    return statuses;
  } finally {
    continueRender(handle);
  }
}
