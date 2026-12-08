import { HTTPException } from 'hono/http-exception';
import { describe, expect, it } from 'vitest';
import { figmaAssetPath, normalizeScale, parseFigmaUrl } from '../figma';

describe('parseFigmaUrl', () => {
  it.each([
    [
      'https://www.figma.com/design/TKGDKdTAx6urxoYiBvgiIV/Untitled?node-id=0-106&t=HwdgrTbp0PdBqecu-1',
      { fileKey: 'TKGDKdTAx6urxoYiBvgiIV', nodeId: '0:106' },
    ],
    ['https://www.figma.com/file/AbCdEf123456/Old-Style?node-id=1%3A2', { fileKey: 'AbCdEf123456', nodeId: '1:2' }],
    ['https://www.figma.com/file/AbCdEf123456/Old-Style?node-id=1:2', { fileKey: 'AbCdEf123456', nodeId: '1:2' }],
    ['https://figma.com/proto/AbCdEf123456/Flow?node-id=12-34&scaling=min-zoom', { fileKey: 'AbCdEf123456', nodeId: '12:34' }],
    ['www.figma.com/design/AbCdEf123456/No-Scheme?node-id=7-8', { fileKey: 'AbCdEf123456', nodeId: '7:8' }],
    [
      'https://www.figma.com/design/MainKey12345/branch/BranchKey678/Name?node-id=1-2',
      { fileKey: 'BranchKey678', nodeId: '1:2', mainFileKey: 'MainKey12345' },
    ],
    ['https://www.figma.com/design/AbCdEf123456/Name?node-id=I1-2%3B3-4', { fileKey: 'AbCdEf123456', nodeId: 'I1:2;3:4' }],
  ])('parses %s', (url, expected) => {
    expect(parseFigmaUrl(url)).toEqual(expected);
  });

  it.each([
    ['https://example.com/design/AbCdEf123456/Name?node-id=1-2', /Not a Figma link/],
    ['https://www.figma.com/design/AbCdEf123456/Name', /no node-id/],
    ['https://www.figma.com/board/AbCdEf123456/Board?node-id=1-2', /Expected a Figma frame link/],
    ['https://www.figma.com/design/../../etc?node-id=1-2', /Expected a Figma frame link/],
    ['https://www.figma.com/design/bad_key!/Name?node-id=1-2', /Unexpected Figma file key/],
    ['https://www.figma.com/design/AbCdEf123456/Name?node-id=1-2%2F..', /Unexpected Figma node-id/],
    ['not a link at all', /Not a valid link/],
  ])('rejects %s', (url, message) => {
    expect(() => parseFigmaUrl(url)).toThrow(message);
    try {
      parseFigmaUrl(url);
    } catch (err) {
      expect(err).toBeInstanceOf(HTTPException);
      expect((err as HTTPException).status).toBe(400);
    }
  });
});

describe('figma asset naming', () => {
  it('builds versioned, repo-relative paths', () => {
    expect(figmaAssetPath('TKGDKdTAx6urxoYiBvgiIV', '0:106', '2219411232', 3)).toBe(
      'assets/figma/TKGDKdTAx6urxoYiBvgiIV/0-106_v2219411232@3x.png',
    );
    expect(figmaAssetPath('AbCdEf123456', 'I1:2;3:4', undefined, 1.5)).toBe('assets/figma/AbCdEf123456/I1-2_3-4_vunknown@1.5x.png');
  });

  it('defaults and bounds the export scale', () => {
    expect(normalizeScale(undefined)).toBe(3);
    expect(normalizeScale('2')).toBe(2);
    expect(() => normalizeScale(5)).toThrow(/0.01 to 4/);
    expect(() => normalizeScale('big')).toThrow(/0.01 to 4/);
  });
});
