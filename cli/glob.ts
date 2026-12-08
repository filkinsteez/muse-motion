import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const GLOB_CHARS = /[*?[\]{}]/;

function segmentToRegExp(segment: string): RegExp {
  let source = '';
  let braceDepth = 0;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]!;
    if (ch === '*') source += '[^/]*';
    else if (ch === '?') source += '[^/]';
    else if (ch === '[') {
      const close = segment.indexOf(']', i + 1);
      if (close < 0) source += '\\[';
      else {
        source += `[${segment.slice(i + 1, close).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`;
        i = close;
      }
    } else if (ch === '{') {
      braceDepth++;
      source += '(?:';
    } else if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      source += ')';
    } else if (ch === ',' && braceDepth > 0) source += '|';
    else source += ch.replace(/[.+^$()|\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

async function listDir(dir: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Expands `*`, `?`, `[...]`, `{a,b}` and `**` against the file system. Returns sorted absolute file paths. */
export async function expandGlob(pattern: string, cwd: string): Promise<string[]> {
  const absolute = path.resolve(cwd, pattern);
  const root = path.parse(absolute).root;
  const segments = absolute.slice(root.length).split(path.sep).filter(Boolean);
  const found = new Set<string>();

  async function walk(dir: string, index: number): Promise<void> {
    if (index === segments.length) {
      const stat = await fs.stat(dir).catch(() => undefined);
      if (stat?.isFile()) found.add(dir);
      return;
    }
    const segment = segments[index]!;
    if (segment === '**') {
      await walk(dir, index + 1);
      for (const entry of await listDir(dir)) {
        if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') await walk(path.join(dir, entry.name), index);
      }
      return;
    }
    if (!GLOB_CHARS.test(segment)) {
      await walk(path.join(dir, segment), index + 1);
      return;
    }
    const matcher = segmentToRegExp(segment);
    for (const entry of await listDir(dir)) {
      if (entry.name.startsWith('.') && !segment.startsWith('.')) continue;
      if (matcher.test(entry.name)) await walk(path.join(dir, entry.name), index + 1);
    }
  }

  await walk(root, 0);
  return [...found].sort();
}

/**
 * Resolves CLI project arguments: files, globs, and directories (all *.muse.json inside).
 * Throws when an argument matches nothing.
 */
export async function resolveProjectArgs(args: string[], cwd: string): Promise<string[]> {
  const files: string[] = [];
  for (const arg of args) {
    if (GLOB_CHARS.test(arg)) {
      const matches = (await expandGlob(arg, cwd)).filter((f) => f.endsWith('.json'));
      if (!matches.length) throw new Error(`No project files match ${arg}`);
      files.push(...matches);
      continue;
    }
    const absolute = path.resolve(cwd, arg);
    const stat = await fs.stat(absolute).catch(() => undefined);
    if (!stat) throw new Error(`Project file not found: ${arg}`);
    if (stat.isDirectory()) {
      const inDir = (await listDir(absolute)).filter((e) => e.isFile() && e.name.endsWith('.muse.json')).map((e) => path.join(absolute, e.name));
      if (!inDir.length) throw new Error(`No *.muse.json files in ${arg}`);
      files.push(...inDir.sort());
    } else {
      files.push(absolute);
    }
  }
  return [...new Set(files)];
}
