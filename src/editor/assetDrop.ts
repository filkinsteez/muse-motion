import type { DragEvent } from 'react';
import { create } from 'zustand';
import type { Asset, CardBeat, Project } from '../engine/schema';
import { currentResolvedBeat, resolvedBeat, seek, select, setPlaying, update } from './actions';
import { uploadFiles } from './media';
import { addScreenCut, planAccepts, primaryBeat, setAvatar, setCardPlate, setDevice, setPlate, setScreen, type DropKind, type DropPlan } from './model/drop';
import { getState, toast } from './store';

export const ASSET_MIME = 'application/x-muse-asset';

export interface AssetDragPayload {
  assetId: string;
  kind: Asset['kind'];
}

/** The asset tile being dragged (drag data can't be read until drop) and the tile last clicked in the bin. */
export const useAssetDrag = create<{ dragging: AssetDragPayload | null; selected: string | null }>()(() => ({ dragging: null, selected: null }));

export function startAssetDrag(e: DragEvent, asset: Asset): void {
  const payload: AssetDragPayload = { assetId: asset.id, kind: asset.kind };
  e.dataTransfer.setData(ASSET_MIME, JSON.stringify(payload));
  e.dataTransfer.effectAllowed = 'copy';
  useAssetDrag.setState({ dragging: payload, selected: asset.id });
}

export function endAssetDrag(): void {
  useAssetDrag.setState({ dragging: null });
}

/** The dropped bin asset (JSON payload, or a bare id from older drags). */
export function droppedAsset(dt: DataTransfer): Asset | undefined {
  const raw = dt.getData(ASSET_MIME);
  if (!raw) return undefined;
  let id = raw;
  try {
    const parsed = JSON.parse(raw) as Partial<AssetDragPayload>;
    if (typeof parsed.assetId === 'string') id = parsed.assetId;
  } catch {
    // a bare id
  }
  return getState().project?.assets.find((a) => a.id === id);
}

/** Bin assets and files from Finder can be dropped on the stage and the timeline. */
export function isMediaDrag(dt: DataTransfer): boolean {
  return dt.types.includes(ASSET_MIME) || dt.types.includes('Files');
}

/** What's being dragged, as far as it's known during dragover; null = a file of unknown type. */
export function draggedKind(dt: DataTransfer): DropKind {
  const own = useAssetDrag.getState().dragging;
  if (own && dt.types.includes(ASSET_MIME)) return own.kind;
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== 'file') continue;
    if (item.type.startsWith('video/')) return 'video';
    if (item.type.startsWith('image/')) return 'image';
    if (item.type.startsWith('audio/')) return 'audio';
    if (item.type === 'application/json') return 'lottie';
  }
  return null;
}

/** Beat-relative frame of the playhead when it's inside `beatId`, else 0. */
function playheadIn(project: Project, beatId: string): { frame: number; inside: boolean } {
  const rb = resolvedBeat(project, beatId);
  const f = getState().frame;
  if (rb && f >= rb.start && f < rb.end) return { frame: f - rb.start, inside: true };
  return { frame: 0, inside: false };
}

/** Selects the beat that changed and, if the playhead is elsewhere, jumps there so the change is visible. */
function showBeat(beatId: string): void {
  const project = getState().project;
  if (!project) return;
  select({ beatId, lineId: undefined });
  const rb = resolvedBeat(project, beatId);
  if (rb && !playheadIn(project, beatId).inside) {
    setPlaying(false);
    seek(rb.start + Math.min(rb.end - rb.start - 1, Math.round(project.fps / 2)));
  }
}

const name = (a: Asset) => a.label?.trim() || a.path.split('/').pop() || a.id;

/** Carries out a drop plan with one undoable edit, then shows the beat it changed. */
export function applyDrop(plan: DropPlan, asset: Asset): boolean {
  const project = getState().project;
  if (!project) return false;
  if (!planAccepts(plan, asset)) {
    toast(`${name(asset)} can't go there; it's in the asset bin.`, 'info');
    return false;
  }
  switch (plan.action) {
    case 'plate':
      update((d) => void setPlate(d, plan.beatId, asset));
      showBeat(plan.beatId);
      toast(asset.kind === 'image' ? 'Scene background updated' : 'Scene plate updated', 'success');
      return true;
    case 'card-plate':
      update((d) => void setCardPlate(d, plan.beatId, asset));
      showBeat(plan.beatId);
      toast(asset.kind === 'image' ? 'Card background updated' : 'Closing video updated', 'success');
      return true;
    case 'screen': {
      const at = playheadIn(project, plan.beatId).frame;
      update((d) => void setScreen(d, plan.beatId, asset, at));
      showBeat(plan.beatId);
      toast('Phone screen updated', 'success');
      return true;
    }
    case 'device':
      update((d) => void setDevice(d, plan.beatId, asset));
      showBeat(plan.beatId);
      toast('Phone frame updated', 'success');
      return true;
    case 'wordmark':
      update((d) => {
        const card = d.beats.find((x): x is CardBeat => x.id === plan.beatId && x.type === 'card');
        if (card) card.wordmark = { ...(card.wordmark ?? {}), asset: asset.id };
      });
      showBeat(plan.beatId);
      toast('Card wordmark updated', 'success');
      return true;
    case 'avatar': {
      update((d) => void setAvatar(d, plan.participantId, asset));
      const p = project.participants.find((x) => x.id === plan.participantId);
      toast(`${p?.displayName ?? 'Speaker'} avatar updated`, 'success');
      return true;
    }
    default:
      return false;
  }
}

/** Uploads a file dragged in from Finder, then applies it like a bin asset (planned again with its real kind). */
export async function dropFile(file: File, plan: (kind: DropKind) => DropPlan): Promise<void> {
  try {
    const [asset] = await uploadFiles([file]);
    if (asset) applyDrop(plan(asset.kind), asset);
  } catch (e) {
    toast(`Couldn't import ${file.name}: ${(e as Error).message}`, 'error', 7000);
  }
}

// ---------- one-click actions on a bin tile ----------

/** The scene beat a plate goes to: the selected one, else the one under the playhead, else the main scene. */
function targetScene(project: Project) {
  const sel = project.beats.find((b) => b.id === getState().selection.beatId);
  if (sel?.type === 'scene') return sel;
  const here = currentResolvedBeat(project, getState().frame)?.beat;
  return here?.type === 'scene' ? here : primaryBeat(project, 'scene');
}

function targetPhone(project: Project) {
  const sel = project.beats.find((b) => b.id === getState().selection.beatId);
  if (sel?.type === 'phone') return sel;
  const here = currentResolvedBeat(project, getState().frame)?.beat;
  return here?.type === 'phone' ? here : primaryBeat(project, 'phone');
}

export function assignScenePlate(asset: Asset): void {
  const project = getState().project;
  const beat = project && targetScene(project);
  if (!beat) return void toast('Add a scene beat first.', 'info');
  applyDrop({ action: 'plate', beatId: beat.id, label: '', jump: false }, asset);
}

export function assignPhoneScreen(asset: Asset): void {
  const project = getState().project;
  const beat = project && targetPhone(project);
  if (!beat) return void toast('Add a phone beat first.', 'info');
  applyDrop({ action: 'screen', beatId: beat.id, label: '', jump: false }, asset);
}

export function addScreenCutAtPlayhead(asset: Asset): void {
  const project = getState().project;
  const beat = project && targetPhone(project);
  if (!project || !beat) return void toast('Add a phone beat first.', 'info');
  const { frame, inside } = playheadIn(project, beat.id);
  if (!inside) return void toast('Move the playhead into the phone beat to place the cut.', 'info');
  update((d) => void addScreenCut(d, beat.id, asset, frame));
  select({ beatId: beat.id });
  toast('Screen cut added', 'success');
}

export function setParticipantAvatar(asset: Asset, participantId: string): void {
  applyDrop({ action: 'avatar', participantId, label: '' }, asset);
}

/** The tile's main action (its button and double-click): videos become the plate, images the phone screen. */
export function primaryUse(asset: Asset): void {
  if (asset.kind === 'video') assignScenePlate(asset);
  else if (asset.kind === 'image') assignPhoneScreen(asset);
}

/** Whether the primary action would change anything (hides "Use" when the asset is already there). */
export function primaryUseLabel(project: Project, asset: Asset): string | null {
  if (asset.kind === 'video') {
    const beat = targetScene(project);
    if (!beat) return null;
    return beat.plate === asset.id ? null : beat.plate ? 'Replace' : 'Use';
  }
  if (asset.kind === 'image') return targetPhone(project) ? 'Use' : null;
  return null;
}

/** Files dropped where nothing handles them would make the browser navigate away from the editor. */
export function installDropGuard(): () => void {
  const guard = (e: globalThis.DragEvent) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  };
  window.addEventListener('dragover', guard);
  window.addEventListener('drop', guard);
  return () => {
    window.removeEventListener('dragover', guard);
    window.removeEventListener('drop', guard);
  };
}
