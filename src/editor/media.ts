import { create } from 'zustand';
import type { Asset, ScreenState } from '../engine/schema';
import { resolvedBeat, update } from './actions';
import { api, uploadAsset } from './api';
import { measureLottieContentBox } from './lottieBounds';
import { remapAssetReferences, sortScreenStates } from './model/edit';
import { isTypingTarget } from './shortcuts';
import { getState, toast } from './store';

export interface Upload {
  id: number;
  name: string;
  progress: number;
  status: 'uploading' | 'processing' | 'error';
  error?: string;
  abort: () => void;
}

/** In-flight uploads, shown in the media bin wherever the file was dropped. */
export const useUploads = create<{ uploads: Upload[] }>()(() => ({ uploads: [] }));

let uploadSeq = 0;

function patchUpload(id: number, patch: Partial<Upload> | null) {
  useUploads.setState((s) => ({
    uploads: patch === null ? s.uploads.filter((u) => u.id !== id) : s.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)),
  }));
}

export function dismissUpload(id: number): void {
  const u = useUploads.getState().uploads.find((x) => x.id === id);
  if (u && u.status !== 'error') u.abort();
  patchUpload(id, null);
}

/** Insert or replace an asset; when a re-sync produced a new id, re-point every reference. */
export function upsertAsset(asset: Asset, replaces?: string): void {
  update((d) => {
    const i = d.assets.findIndex((a) => a.id === (replaces ?? asset.id));
    if (i >= 0) d.assets[i] = asset;
    else {
      const same = d.assets.findIndex((a) => a.id === asset.id);
      if (same >= 0) d.assets[same] = asset;
      else d.assets.push(asset);
    }
    if (replaces && replaces !== asset.id) {
      d.assets = d.assets.filter((a, idx, arr) => arr.findIndex((b) => b.id === a.id) === idx);
      remapAssetReferences(d, replaces, asset.id);
    }
  });
}

/** Uploads files into assets/ (kind comes from the file type) and adds them to the project. */
export function uploadFiles(files: FileList | File[]): Promise<Asset[]> {
  return Promise.all(
    Array.from(files).map((file) => {
      const id = ++uploadSeq;
      const { promise, abort } = uploadAsset(file, undefined, (p) => patchUpload(id, { progress: p, status: p >= 1 ? 'processing' : 'uploading' }));
      useUploads.setState((s) => ({ uploads: [...s.uploads, { id, name: file.name, progress: 0, status: 'uploading', abort }] }));
      return promise.then(
        async (uploaded) => {
          const contentBox =
            uploaded.kind === 'lottie' && !uploaded.contentBox
              ? await measureLottieContentBox(uploaded).catch(() => null)
              : null;
          const asset = contentBox ? { ...uploaded, contentBox } : uploaded;
          upsertAsset(asset);
          patchUpload(id, null);
          return asset;
        },
        (e: Error) => {
          patchUpload(id, { status: 'error', error: e.message });
          throw e;
        },
      );
    }),
  );
}

export function isFigmaUrl(text: string): boolean {
  return /^https?:\/\/([\w-]+\.)?figma\.com\/(design|file|proto)\//i.test(text.trim());
}

/** Imports a Figma frame link as an image (3×) and adds it to the project. */
export async function importFigmaLink(url: string): Promise<Asset> {
  const asset = await api.figmaImport(url.trim(), 3);
  upsertAsset(asset);
  return asset;
}

/** Puts a pasted screen into the selected phone beat: it replaces the screen showing at the playhead. */
function assignPasted(asset: Asset): void {
  const s = getState();
  const project = s.project;
  const beat = project?.beats.find((b) => b.id === s.selection.beatId);
  const name = asset.label ?? asset.path.split('/').pop() ?? asset.id;
  if (!project || beat?.type !== 'phone' || (asset.kind !== 'image' && asset.kind !== 'video' && asset.kind !== 'avatar')) {
    toast(`Added ${name} to the media bin`, 'success');
    return;
  }
  const rb = resolvedBeat(project, beat.id);
  const at = rb && s.frame >= rb.start && s.frame < rb.end ? s.frame - rb.start : 0;
  let index = -1;
  beat.screen.forEach((st, i) => {
    if (st.atFrame <= at) index = i;
  });
  update((d) => {
    const b = d.beats.find((x) => x.id === beat.id);
    if (b?.type !== 'phone') return;
    const current = index >= 0 ? b.screen[index] : undefined;
    const atFrame = current && current.kind !== 'thread' ? current.atFrame : at;
    const next: ScreenState = asset.kind === 'video' ? { kind: 'video', atFrame, asset: asset.id } : { kind: 'image', atFrame, asset: asset.id, fit: 'cover' };
    if (current && current.kind !== 'thread') b.screen[index] = next;
    else b.screen.push(next);
    sortScreenStates(d, beat.id);
  });
  toast(`Screen replaced with ${name}`, 'success');
}

/** ⌘V outside a text field: a Figma link or an image goes into the selected phone beat (else the bin). */
export function installPasteImport(): () => void {
  const onPaste = (e: ClipboardEvent) => {
    if (e.defaultPrevented || isTypingTarget(e.target) || !getState().project) return;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    const file = e.clipboardData?.files[0];
    if (!isFigmaUrl(text) && !file) return;
    e.preventDefault();
    const job = isFigmaUrl(text) ? importFigmaLink(text) : uploadFiles([file!]).then((a) => a[0]);
    job.then(assignPasted).catch((err: Error) => toast(err.message, 'error', 7000));
  };
  window.addEventListener('paste', onPaste);
  return () => window.removeEventListener('paste', onPaste);
}

export async function resyncFigma(asset: Asset): Promise<void> {
  try {
    const r = await api.figmaResync(asset);
    if (r.changed) {
      upsertAsset(r.asset, asset.id);
      toast('Updated from Figma', 'success');
    } else toast('Already up to date', 'info');
  } catch (e) {
    toast(`Re-sync failed: ${(e as Error).message}`, 'error', 6000);
  }
}
