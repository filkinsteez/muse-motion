import { expect, it } from 'vitest';
import { DriveDelivery, driveId } from './drive';

it('uses an exact Drive parent, verifies sizes, and reuses an upload after a lost response', async () => {
  const files = new Map<string, object>();
  let uploads = 0;
  const command = async (action: string, args: string[]) => {
    if (action === 'list') {
      const name = args[0].split("name = '")[1].slice(0, -1);
      return files.has(name) ? [files.get(name)] : [];
    }
    if (action === 'create-folder') {
      expect(args).toContain('--parent-id=batch123');
      files.set('Japanese', { id: 'folder123', mimeType: 'application/vnd.google-apps.folder' });
    } else {
      expect(args).toContain('--folder-id=folder123');
      expect(args).toContain('--title=cut_0123456789ab.mp4');
      uploads++;
      files.set('cut_0123456789ab.mp4', { id: 'file123', mimeType: 'video/mp4', size: '100' });
      throw new Error('Disconnected');
    }
  };
  const parent = driveId('https://drive.google.com/drive/folders/batch123?usp=sharing');
  const send = (bytes: number) => new DriveDelivery(parent, command).upload('ja-JP', 'cut.mp4', '0123456789abcdef', bytes);
  await expect(send(100)).rejects.toThrow('Disconnected');
  await expect(send(100)).resolves.toContain('file123');
  await expect(send(110)).rejects.toThrow('Could not verify');
  expect(uploads).toBe(1);
});
