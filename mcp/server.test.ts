import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_ENTRY = path.join(REPO_ROOT, 'mcp', 'server.ts');
const FIXTURE_SRC = path.join(REPO_ROOT, 'projects', 'parents-school-pickup.muse.json');

const EXPECTED_TOOLS = [
  'muse_list_projects',
  'muse_get_project',
  'muse_create_project',
  'muse_set_dialogue',
  'muse_update_beat',
  'muse_import_asset',
  'muse_import_asset_from_url',
  'muse_import_figma',
  'muse_validate',
  'muse_analyze_motion',
  'muse_export_beat_sheet',
  'muse_render',
  'muse_get_render_status',
  'muse_preview_frames',
  'muse_open_editor',
] as const;

function buildCleanEnv(repoRoot: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || k === 'FIGMA_TOKEN') continue;
    env[k] = v;
  }
  env.MUSE_REPO_ROOT = repoRoot;
  return env;
}

function parseToolJson(result: Awaited<ReturnType<Client['callTool']>>): Record<string, unknown> {
  const content = result.content as Array<{ type: string; text?: string }>;
  expect(Array.isArray(content)).toBe(true);
  expect(content.length).toBeGreaterThan(0);
  const first = content[0]!;
  expect(first.type).toBe('text');
  return JSON.parse(first.text ?? '') as Record<string, unknown>;
}

async function writeSolidPng(absPath: string, width: number, height: number, rgb: [number, number, number]): Promise<void> {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    png.data[i * 4] = rgb[0];
    png.data[i * 4 + 1] = rgb[1];
    png.data[i * 4 + 2] = rgb[2];
    png.data[i * 4 + 3] = 255;
  }
  await fs.writeFile(absPath, PNG.sync.write(png));
}

describe('muse-studio MCP server (real stdio JSON-RPC)', () => {
  let tmpRoot = '';
  let samplePngPath = '';
  let client: Client;
  let transport: StdioClientTransport;
  let stderrChunks: string[] = [];

  beforeAll(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-mcp-test-'));
    await fs.mkdir(path.join(tmpRoot, 'projects'), { recursive: true });
    await fs.copyFile(FIXTURE_SRC, path.join(tmpRoot, 'projects', 'parents-school-pickup.muse.json'));

    samplePngPath = path.join(tmpRoot, 'sample-white.png');
    await writeSolidPng(samplePngPath, 32, 32, [255, 255, 255]);

    transport = new StdioClientTransport({
      command: 'npx',
      args: ['tsx', SERVER_ENTRY],
      cwd: REPO_ROOT,
      env: buildCleanEnv(tmpRoot),
      stderr: 'pipe',
    });
    transport.stderr?.on('data', (chunk: Buffer | string) => {
      stderrChunks.push(chunk.toString());
    });

    client = new Client({ name: 'muse-mcp-test-client', version: '0.1.0' });
    await client.connect(transport);
  }, 30_000);

  afterAll(async () => {
    const pid = transport?.pid ?? null;
    try {
      await client?.close();
    } catch {
      // Ignore close race on shutdown.
    }
    try {
      await transport?.close();
    } catch {
      // Ignore close race on shutdown.
    }
    if (pid) {
      // Wait briefly for child process to exit cleanly.
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        try {
          process.kill(pid, 0);
          await new Promise((r) => setTimeout(r, 50));
        } catch {
          break;
        }
      }
    }
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('lists all 15 tools with valid object JSON schemas', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toHaveLength(15);
    for (const expected of EXPECTED_TOOLS) {
      expect(names).toContain(expected);
    }
    for (const tool of tools) {
      expect(tool.description?.trim().length).toBeGreaterThan(10);
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('lists projects and returns structured summary + full JSON via muse_get_project', async () => {
    const listRes = await client.callTool({ name: 'muse_list_projects', arguments: {} });
    expect(listRes.isError).toBeFalsy();
    const listData = parseToolJson(listRes);
    expect(listData.repoRoot).toBe(tmpRoot);
    expect(listData.count).toBe(1);
    const projects = listData.projects as Array<{ id: string }>;
    expect(projects[0]?.id).toBe('parents-school-pickup');

    const getRes = await client.callTool({
      name: 'muse_get_project',
      arguments: { projectId: 'parents-school-pickup' },
    });
    expect(getRes.isError).toBeFalsy();
    const summary = parseToolJson(getRes);
    expect(summary.id).toBe('parents-school-pickup');
    expect(summary.fps).toBe(24);
    expect(summary.locales).toEqual(expect.arrayContaining(['en-US', 'ja-JP', 'de-DE']));
    const beats = summary.beats as Array<{ id: string; startTimecode: string; endTimecode: string }>;
    expect(beats.length).toBeGreaterThanOrEqual(4);
    expect(beats[0]!.startTimecode).toBe('00:00:00');
    expect((summary.warnings as { total: number }).total).toBeTypeOf('number');

    const fullRes = await client.callTool({
      name: 'muse_get_project',
      arguments: { projectId: 'parents-school-pickup', full: true },
    });
    expect(fullRes.isError).toBeFalsy();
    const raw = parseToolJson(fullRes);
    expect(raw.schemaVersion).toBe(1);
    expect(Array.isArray(raw.beats)).toBe(true);
    expect(Array.isArray(raw.conversations)).toBe(true);
  });

  it('clones fixture via muse_create_project, updates dialogue + autoTime + ja-JP, updates beats, and validates', async () => {
    // 1. Clone fixture
    const createRes = await client.callTool({
      name: 'muse_create_project',
      arguments: {
        name: 'Ski Weekend Test',
        fromId: 'parents-school-pickup',
        notes: 'Created by MCP stdio integration test',
      },
    });
    expect(createRes.isError).toBeFalsy();
    const created = parseToolJson(createRes);
    expect(created.id).toBe('ski-weekend-test');
    expect(created.fromId).toBe('parents-school-pickup');
    expect(created.editorUrl).toBe('http://localhost:5173/?project=ski-weekend-test');

    // 2. Update base dialogue with autoTime
    const dialogueRes = await client.callTool({
      name: 'muse_set_dialogue',
      arguments: {
        projectId: 'ski-weekend-test',
        conversationId: 'pickup',
        autoTime: true,
        lines: [
          { speaker: 'muse-a', text: 'Which weekend works for Sam to ski?' },
          { speaker: 'muse-b', text: "The 16th! Sam's free all weekend." },
          { speaker: 'muse-a', text: 'Booked: a cabin by the slopes.' },
        ],
      },
    });
    expect(dialogueRes.isError).toBeFalsy();
    const dialogue = parseToolJson(dialogueRes);
    expect(dialogue.autoTimed).toBe(true);
    expect(dialogue.locale).toBe('en-US');
    const enLines = dialogue.lines as Array<{ id: string; text: string; inFrame: number }>;
    expect(enLines).toHaveLength(3);
    expect(enLines[0]!.inFrame).toBe(5);
    expect(enLines[1]!.inFrame).toBeGreaterThan(enLines[0]!.inFrame);
    expect(enLines[2]!.inFrame).toBeGreaterThan(enLines[1]!.inFrame);
    expect(Array.isArray(dialogue.warnings)).toBe(true);

    // 3. Add ja-JP locale override with autoTime (base untouched)
    const jaRes = await client.callTool({
      name: 'muse_set_dialogue',
      arguments: {
        projectId: 'ski-weekend-test',
        conversationId: 'pickup',
        locale: 'ja-JP',
        autoTime: true,
        lines: [
          { text: 'サムはどの週末ならスキーに行ける？' },
          { text: '16日だよ！週末ずっと空いてるって。' },
          { text: 'ゲレンデ横のキャビンを予約したよ。' },
        ],
        participantLabels: {
          'muse-a': { ownerLabel: 'あなたのMuse' },
          'muse-b': { ownerLabel: 'サムのMuse' },
        },
      },
    });
    expect(jaRes.isError).toBeFalsy();
    const jaData = parseToolJson(jaRes);
    expect(jaData.locale).toBe('ja-JP');
    const jaLines = jaData.lines as Array<{ text: string; inFrame: number }>;
    expect(jaLines[0]!.text).toBe('サムはどの週末ならスキーに行ける？');
    expect(jaLines[1]!.inFrame).toBeGreaterThan(jaLines[0]!.inFrame);

    // Confirm base en-US copy remained intact
    const checkRaw = JSON.parse(await fs.readFile(path.join(tmpRoot, 'projects', 'ski-weekend-test.muse.json'), 'utf8')) as {
      conversations: Array<{ id: string; lines: Array<{ id: string; text: string }> }>;
      locales: Record<string, { text: Record<string, string>; timing: Record<string, { inFrame: number }> }>;
    };
    const pickupConv = checkRaw.conversations.find((c) => c.id === 'pickup')!;
    expect(pickupConv.lines[0]!.text).toBe('Which weekend works for Sam to ski?');
    expect(checkRaw.locales['ja-JP']!.text[pickupConv.lines[0]!.id]).toBe('サムはどの週末ならスキーに行ける？');
    expect(checkRaw.locales['ja-JP']!.timing[pickupConv.lines[1]!.id]!.inFrame).toBeGreaterThan(5);

    // 4. Update phone beat: museChat typeSeconds/typeVariation + punchIn + layout scalePercent + finish
    const phoneUpdateRes = await client.callTool({
      name: 'muse_update_beat',
      arguments: {
        projectId: 'ski-weekend-test',
        beatId: 'request-phone',
        device: { kind: 'webgl3d', finish: 'silver' },
        layout: { '9x16': { scalePercent: 112 } },
        punchIn: { mode: 'zoom', startFrame: 32, durationFrames: 18, scale: 1.65 },
        screenUpdate: { typeSeconds: 1.85, sendPauseSeconds: 0.45, typeVariation: 0.72 },
      },
    });
    expect(phoneUpdateRes.isError).toBeFalsy();
    const updatedPhone = parseToolJson(phoneUpdateRes).beat as {
      device: { kind: string; finish: string };
      punchIn: { mode: string; durationFrames: number; scale: number };
      screen: Array<{ typeSeconds: number; sendPauseSeconds: number; typeVariation: number }>;
      layout: Record<string, { height: number }>;
    };
    expect(updatedPhone.device.finish).toBe('silver');
    expect(updatedPhone.punchIn.mode).toBe('zoom');
    expect(updatedPhone.punchIn.durationFrames).toBe(18);
    expect(updatedPhone.punchIn.scale).toBe(1.65);
    expect(updatedPhone.screen[0]!.typeSeconds).toBe(1.85);
    expect(updatedPhone.screen[0]!.sendPauseSeconds).toBe(0.45);
    expect(updatedPhone.screen[0]!.typeVariation).toBe(0.72);
    expect(updatedPhone.layout['9x16']!.height).toBe(Math.round((1240 * 112) / 100));

    // Update payoff-phone to coded invoices Space
    const spaceUpdateRes = await client.callTool({
      name: 'muse_update_beat',
      arguments: {
        projectId: 'ski-weekend-test',
        beatId: 'payoff-phone',
        screenUpdate: { kind: 'space', space: 'invoices', animate: true },
      },
    });
    expect(spaceUpdateRes.isError).toBeFalsy();
    const updatedPayoff = parseToolJson(spaceUpdateRes).beat as { screen: Array<{ kind: string; space: string }> };
    expect(updatedPayoff.screen[0]!.kind).toBe('space');
    expect(updatedPayoff.screen[0]!.space).toBe('invoices');

    // Retime the collaborator flow, then patch buildStart alone: the flow cues survive.
    const flow = [
      { id: 'more', atFrame: 30 },
      { id: 'send', atFrame: 210, durationFrames: 30 },
    ];
    const flowRes = await client.callTool({
      name: 'muse_update_beat',
      arguments: {
        projectId: 'ski-weekend-test',
        beatId: 'payoff-phone',
        screenUpdate: { space: 'figma-ski-trip-collaborators', flow },
      },
    });
    expect(flowRes.isError).toBeFalsy();
    const buildRes = await client.callTool({
      name: 'muse_update_beat',
      arguments: { projectId: 'ski-weekend-test', beatId: 'payoff-phone', screenUpdate: { buildStart: 6 } },
    });
    expect(buildRes.isError).toBeFalsy();
    const flowPayoff = parseToolJson(buildRes).beat as { screen: Array<{ space: string; buildStart: number; flow: unknown }> };
    expect(flowPayoff.screen[0]).toMatchObject({ space: 'figma-ski-trip-collaborators', buildStart: 6, flow });
    const badFlowRes = await client.callTool({
      name: 'muse_update_beat',
      arguments: { projectId: 'ski-weekend-test', beatId: 'payoff-phone', screenUpdate: { flow: [{ id: 'wave', atFrame: 4 }] } },
    });
    expect(badFlowRes.isError).toBe(true);

    // 5. Validate project
    const valRes = await client.callTool({
      name: 'muse_validate',
      arguments: { projectId: 'ski-weekend-test', format: '9x16', locale: 'en-US' },
    });
    expect(valRes.isError).toBeFalsy();
    const valData = parseToolJson(valRes);
    expect(valData.format).toBe('9x16');
    expect(valData.locale).toBe('en-US');
    expect(valData.summary).toMatchObject({
      total: expect.any(Number),
      errors: expect.any(Number),
      warnings: expect.any(Number),
      info: expect.any(Number),
    });
    expect(Array.isArray(valData.warnings)).toBe(true);
  });

  it('exports exact Weave beat sheet JSON, Markdown table, and Seedance prompt matching cue timestamps', async () => {
    const res = await client.callTool({
      name: 'muse_export_beat_sheet',
      arguments: {
        projectId: 'parents-school-pickup',
        beatId: 'agents-scene',
        video: 'parents',
        scene: 'pickup',
        pair: 'plushduo',
        endingGesture: 'fist-bump',
      },
    });
    expect(res.isError).toBeFalsy();
    const exported = parseToolJson(res);
    const sheet = exported.beatSheet as {
      kind: string;
      version: number;
      id: string;
      fps: number;
      handle: { sec: number; frames: number };
      sceneLength: { sec: number; frames: number };
      duration: { sec: number; frames: number };
      cast: { left: { participant: string; label: string }; right: { participant: string; label: string } };
      beats: Array<{ id: string; type: string; cueFrame: number; frame: number; sec: number; speaker: string; text?: string }>;
    };

    expect(sheet.kind).toBe('muse-beat-sheet');
    expect(sheet.version).toBe(1);
    expect(sheet.id).toBe('mn_parents_pickup_beats_v01');
    expect(sheet.fps).toBe(24);
    expect(sheet.handle).toEqual({ sec: 1, frames: 24 });
    expect(sheet.sceneLength).toEqual({ sec: 7.33, frames: 176 });
    expect(sheet.duration).toEqual({ sec: 10, frames: 240 });
    expect(sheet.cast.left.participant).toBe('muse-a');
    expect(sheet.cast.right.participant).toBe('muse-b');

    // Verify exact cue -> clip frame & second conversion matching Weave Beat By Beat Skill §6
    expect(sheet.beats.map((b) => [b.type, b.cueFrame, b.frame, b.sec, b.speaker])).toEqual([
      ['line', 5, 29, 1.21, 'left'],
      ['line', 51, 75, 3.13, 'right'],
      ['line', 76, 100, 4.17, 'right'],
      ['line', 105, 129, 5.38, 'left'],
      ['gesture', 134, 158, 6.58, 'both'],
      ['hold', 158, 182, 7.58, 'both'],
    ]);

    const markdown = exported.markdown as string;
    expect(markdown).toContain('**Beat sheet mn_parents_pickup_beats_v01**');
    expect(markdown).toContain('| 1.21 s | 29 | 5 | left |');
    expect(markdown).toContain('| 3.13 s | 75 | 51 | right |');
    expect(markdown).toContain('| 4.17 s | 100 | 76 | right |');
    expect(markdown).toContain('| 5.38 s | 129 | 105 | left |');
    expect(markdown).toContain('| 6.58 s | 158 | 134 | both | fist bump |');
    expect(markdown).toContain('| 7.58 s | 182 | 158 | both | hold |');
    expect(markdown).toContain('```json');

    const prompt = exported.seedancePrompt as string;
    expect(prompt).toContain('The two characters work diligently:');
    expect(prompt).toContain('The clip runs 10 seconds.');
    expect(prompt).toContain('For the first 1.0 second both hold the exact poses of the reference image');
    expect(prompt).toContain('At 1.2 seconds, the left character');
    expect(prompt).toContain('At 3.1 seconds, the right character');
    expect(prompt).toContain('At 4.2 seconds, the right character');
    expect(prompt).toContain('At 5.4 seconds, the left character');
    expect(prompt).toContain('At 6.6 seconds, both lean over the middle of the table and bump their rounded mitten paws together, touching at 7.1 seconds, then sit back.');
    expect(prompt).toContain('From 7.6 seconds to the end, both settle back into their work and hold still.');
    expect(prompt).toContain('Sound: soft room tone, keyboard taps and pen scratches only, with no voices, speech or music.');
    // Section 7 rule 4: bubble text must never leak into the Seedance motion prompt
    expect(prompt).not.toContain('Can Dan cover');
    expect(prompt).not.toContain('3PM');

    // Verify heart-react and none variants too
    const heartRes = await client.callTool({
      name: 'muse_export_beat_sheet',
      arguments: {
        projectId: 'parents-school-pickup',
        video: 'friends',
        scene: 'skitrip',
        pair: 'skiduo',
        endingGesture: 'heart-react',
      },
    });
    expect(heartRes.isError).toBeFalsy();
    const heartExport = parseToolJson(heartRes);
    expect(heartExport.seedancePrompt as string).toContain('presses both mitten paws to its chest');

    const noneRes = await client.callTool({
      name: 'muse_export_beat_sheet',
      arguments: {
        projectId: 'parents-school-pickup',
        endingGesture: 'none',
      },
    });
    expect(noneRes.isError).toBeFalsy();
    const noneSheet = parseToolJson(noneRes).beatSheet as { beats: Array<{ type: string; cueFrame: number }> };
    expect(noneSheet.beats.some((b) => b.type === 'gesture')).toBe(false);
    expect(noneSheet.beats[noneSheet.beats.length - 1]).toMatchObject({ type: 'hold', cueFrame: 134 });
  });

  it('imports a local image asset with sha256 dedupe, handles missing FIGMA_TOKEN cleanly, and returns editor URL', async () => {
    const imp1 = await client.callTool({
      name: 'muse_import_asset',
      arguments: {
        projectId: 'ski-weekend-test',
        filePath: samplePngPath,
        assignToBeatId: 'payoff-phone',
        assignRole: 'background',
      },
    });
    expect(imp1.isError).toBeFalsy();
    const data1 = parseToolJson(imp1);
    const asset1 = data1.asset as { id: string; path: string; width: number; height: number; edgeColor?: string };
    expect(asset1.width).toBe(32);
    expect(asset1.height).toBe(32);
    expect(asset1.edgeColor).toBe('#ffffff');
    expect(asset1.path).toMatch(/^assets\/images\/sample-white-[a-f0-9]{8}\.png$/);
    expect(data1.deduplicatedOnDisk).toBe(false);
    expect(data1.assigned).toEqual({ beatId: 'payoff-phone', role: 'background' });

    // Re-importing identical bytes deduplicates on disk and reuses asset id
    const imp2 = await client.callTool({
      name: 'muse_import_asset',
      arguments: { projectId: 'ski-weekend-test', filePath: samplePngPath },
    });
    expect(imp2.isError).toBeFalsy();
    const data2 = parseToolJson(imp2);
    expect(data2.deduplicatedOnDisk).toBe(true);
    expect(data2.reusedInProject).toBe(true);
    expect((data2.asset as { id: string }).id).toBe(asset1.id);

    // Missing FIGMA_TOKEN returns actionable .env.local instructions
    const figmaRes = await client.callTool({
      name: 'muse_import_figma',
      arguments: {
        projectId: 'ski-weekend-test',
        url: 'https://www.figma.com/design/TKGDKdTAx6urxoYiBvgiIV/Muse?node-id=39-2320',
      },
    });
    expect(figmaRes.isError).toBe(true);
    const figmaErr = parseToolJson(figmaRes);
    expect(figmaErr.error as string).toContain('FIGMA_TOKEN');
    expect(figmaErr.error as string).toContain('.env.local');

    // muse_open_editor returns URL without launching browser
    const openRes = await client.callTool({
      name: 'muse_open_editor',
      arguments: { projectId: 'ski-weekend-test', launchBrowser: false },
    });
    expect(openRes.isError).toBeFalsy();
    const openData = parseToolJson(openRes);
    expect(openData.url).toBe('http://localhost:5173/?project=ski-weekend-test');
    expect(openData.launched).toBe(false);
    expect(openData.startCommand).toBe('npm run dev');
  });

  it('keeps raw stdout 100% valid JSON-RPC with zero stray log pollution and exits cleanly on EOF', async () => {
    const child = spawn('npx', ['tsx', SERVER_ENTRY], {
      cwd: REPO_ROOT,
      env: buildCleanEnv(tmpRoot),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdoutRaw = '';
    let stderrRaw = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutRaw += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderrRaw += chunk;
    });

    const waitForMessages = (count: number, timeoutMs = 15_000): Promise<string[]> =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${count} JSON-RPC lines. stdout=${stdoutRaw} stderr=${stderrRaw}`)), timeoutMs);
        const check = () => {
          const lines = stdoutRaw.split('\n').filter((l) => l.trim().length > 0);
          if (lines.length >= count) {
            clearTimeout(timer);
            resolve(lines);
          }
        };
        child.stdout.on('data', check);
        check();
      });

    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'raw-stdout-check', version: '0.1.0' },
        },
      })}\n`,
    );
    await waitForMessages(1);

    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`);
    await waitForMessages(2);

    const exitPromise = new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('MCP server did not exit cleanly after stdin EOF'));
      }, 5000);
      child.once('exit', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });

    child.stdin.end();
    const exitCode = await exitPromise;
    expect(exitCode).toBe(0);

    const lines = stdoutRaw.split('\n').filter((l) => l.trim().length > 0);
    expect(lines.length).toBe(2);
    for (const line of lines) {
      const parsed = JSON.parse(line) as { jsonrpc?: string; id?: number };
      expect(parsed.jsonrpc).toBe('2.0');
    }
    // Diagnostics should go strictly to stderr, never stdout
    expect(stderrRaw).toContain('[muse-mcp]');
  }, 25_000);
});
