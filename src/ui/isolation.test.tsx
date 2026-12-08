import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '@tailwindcss/node';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { COMPOSITION_CLASS, Composition } from '../compositions/Composition';
import { layerVisibility } from '../engine/contracts';
import { createEmptyProject } from '../engine/defaults';
import { getFormat } from '../engine/formats';
import { defaultAssetUrl, FrameContext, type FrameContextValue } from '../engine/FrameContext';
import { buildTimeline } from '../engine/timeline';

// Fast guards for the editor/composition boundary. The pixel-level proof is parity.smoke.test.ts.

const SCOPE = `@scope (.editor-ui) to (.${COMPOSITION_CLASS})`;

interface Block {
  prelude: string;
  declarations: string[];
  children: Block[];
}

/** Splits compiled CSS into nested blocks. Enough for Tailwind's output, which has no braces inside strings. */
function parseBlocks(css: string): Block[] {
  const root: Block = { prelude: '', declarations: [], children: [] };
  const stack = [root];
  let buffer = '';
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]!;
    if (ch === '/' && css[i + 1] === '*') {
      i = css.indexOf('*/', i + 2) + 1;
      continue;
    }
    if (ch === '{') {
      const block: Block = { prelude: buffer.trim(), declarations: [], children: [] };
      stack[stack.length - 1]!.children.push(block);
      stack.push(block);
      buffer = '';
    } else if (ch === '}' || ch === ';') {
      if (buffer.trim()) stack[stack.length - 1]!.declarations.push(buffer.trim());
      if (ch === '}') stack.pop();
      buffer = '';
    } else {
      buffer += ch;
    }
  }
  return root.children;
}

/**
 * Style rules outside the editor scope that could select a composition element. Allowed: rules that only set
 * custom properties, and rules whose selectors are all single classes (compositions carry no classes besides
 * the scope limit itself).
 */
function unscopedRules(blocks: Block[], scopes: string[]): string[] {
  const found: string[] = [];
  for (const block of blocks) {
    const { prelude } = block;
    if (prelude.startsWith('@scope')) {
      scopes.push(prelude.replace(/\s+/g, ' '));
    } else if (/^@(keyframes|property|font-face)\b/.test(prelude)) {
      continue;
    } else if (prelude.startsWith('@')) {
      found.push(...unscopedRules(block.children, scopes));
    } else {
      const customOnly = block.declarations.every((d) => d.startsWith('--'));
      const classOnly = prelude.split(',').every((s) => /^\.[\w-]+$/.test(s.trim()));
      if (!customOnly && !classOnly) found.push(prelude);
    }
  }
  return found;
}

// Utilities with descendant selectors and variants must land inside the scope too.
const CANDIDATES = ['flex', 'h-7', '[&_svg]:size-4', '*:text-xs', 'dark:bg-input/30', 'hover:bg-accent', 'shadow-md', 'animate-spin'];

async function compileCss(relativePath: string): Promise<string> {
  const file = await realpath(path.join(path.dirname(fileURLToPath(import.meta.url)), relativePath));
  const compiler = await compile(await readFile(file, 'utf8'), { base: path.dirname(file), onDependency: () => undefined });
  return compiler.build(CANDIDATES);
}

describe('editor stylesheet', () => {
  it('keeps every element-matching rule out of the composition', async () => {
    const css = await compileCss('editor.css');
    const scopes: string[] = [];
    expect(unscopedRules(parseBlocks(css), scopes)).toEqual([]);
    expect(scopes.length).toBeGreaterThanOrEqual(2);
    expect(new Set(scopes)).toEqual(new Set([SCOPE]));
    expect(css).toContain('.\\[\\&_svg\\]\\:size-4 svg');
  });

  it('flags the stock global Tailwind + shadcn setup', async () => {
    const leaks = unscopedRules(parseBlocks(await compileCss('dev/unscoped.css')), []);
    expect(leaks).toEqual(expect.arrayContaining(['img, video', 'body', '.\\[\\&_svg\\]\\:size-4 svg']));
  });
});

describe('composition root', () => {
  it('carries the scope limit, its own lang, and render-page values for inherited properties', () => {
    const project = createEmptyProject('Isolation');
    const value: FrameContextValue = {
      project,
      timeline: buildTimeline(project),
      frame: 0,
      fps: project.fps,
      format: getFormat('9x16'),
      locale: 'ja-JP',
      mode: 'render',
      playing: false,
      layers: layerVisibility('combined'),
      assetUrl: defaultAssetUrl,
      showPlaceholderLabels: true,
    };
    const html = renderToStaticMarkup(
      <FrameContext.Provider value={value}>
        <Composition />
      </FrameContext.Provider>,
    );
    expect(html).toContain(`class="${COMPOSITION_CLASS}"`);
    expect(html).toContain('lang="ja-JP"');
    for (const declaration of ['color:#000', 'color-scheme:light', 'font-size:16px', 'line-height:normal', 'letter-spacing:normal', '-webkit-font-smoothing:auto', 'text-align:start', 'font-weight:400']) {
      expect(html).toContain(declaration);
    }
  });
});
