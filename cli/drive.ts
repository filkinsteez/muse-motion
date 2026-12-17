import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import type { VideoLocale } from '../src/engine/videoCopy.js';

const run = promisify(execFile);
export const languageFolders: Record<VideoLocale, string> = {
  'en-GB': 'UK English',
  'pt-BR': 'Brazilian Portuguese',
  'ja-JP': 'Japanese',
  'es-419': 'Latin American Spanish',
  'de-DE': 'German',
};

export function driveId(input: string): string {
  const id = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)/.exec(input)?.[1] ?? input;
  if (!/^[\w-]+$/.test(id)) throw new Error('Expected a Google Drive folder link or ID.');
  return id;
}

type DriveEntry = { id: string; name: string; mimeType: string; size?: number | string };
type DriveCommand = (action: string, args: string[]) => Promise<unknown>;

async function meta(action: string, args: string[]) {
  const command = ['google.drive', action, ...args, '-o', 'json'];
  if (action !== 'list') await run('meta', ['--validate-only', ...command]);
  const { stdout } = await run('meta', command, { timeout: 300_000 });
  return JSON.parse(stdout);
}

/** Check the destination on retries, including after an upload whose response was lost. */
export class DriveDelivery {
  private readonly folders = new Map<VideoLocale, string>();

  constructor(private readonly parent: string, private readonly command: DriveCommand = meta) {}

  private async lookup(parent: string, name: string): Promise<DriveEntry | undefined> {
    const escaped = name.replaceAll("'", "\\'");
    const result = await this.command('list', [
      `--query='${driveId(parent)}' in parents and trashed = false and name = '${escaped}'`,
      '--columns=name,id,mimeType,size', '--limit=2',
    ]);
    if (!Array.isArray(result)) throw new Error('Unexpected Google Drive list response.');
    if (result.length > 1) throw new Error(`Multiple Drive entries named ${name} in ${parent}.`);
    return result[0];
  }

  private async languageFolder(locale: VideoLocale) {
    const known = this.folders.get(locale);
    if (known) return known;
    const name = languageFolders[locale];
    let folder = await this.lookup(this.parent, name);
    if (!folder) {
      await this.command('create-folder', [`--parent-id=${this.parent}`, `--name=${name}`, '--private']);
      folder = await this.lookup(this.parent, name);
    }
    if (folder?.mimeType !== 'application/vnd.google-apps.folder') throw new Error(`Cannot verify folder ${name}.`);
    this.folders.set(locale, folder.id);
    console.log(`${name}  https://drive.google.com/drive/folders/${folder.id}`);
    return folder.id;
  }

  async upload(locale: VideoLocale, file: string, digest: string, bytes: number) {
    if (bytes > 50 * 1024 * 1024) throw new Error(`${file} exceeds the Meta CLI laptop upload limit of 50 MiB.`);
    const parent = await this.languageFolder(locale);
    const name = path.basename(file, '.mp4') + '_' + digest.slice(0, 12) + '.mp4';
    let entry = await this.lookup(parent, name);
    if (!entry) {
      await this.command('upload', [`--folder-id=${parent}`, `--title=${name}`, `--file=file://${path.resolve(file)}`]);
      entry = await this.lookup(parent, name);
    }
    if (entry?.mimeType !== 'video/mp4' || Number(entry.size) !== bytes) {
      throw new Error(`Could not verify ${name} on Drive. Resume the batch to check again.`);
    }
    return `https://drive.google.com/file/d/${entry.id}/view`;
  }
}
