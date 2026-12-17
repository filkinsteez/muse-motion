import { CheckIcon, ChevronsUpDownIcon, ImageIcon, LinkIcon, SparklesIcon, UploadIcon, VideoIcon } from 'lucide-react';
import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react';
import { Input } from '../../components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { Spinner } from '../../components/ui/spinner';
import type { Asset } from '../../engine/schema';
import { cn } from '../../lib/utils';
import { assetUrl } from '../api';
import { droppedAsset, endAssetDrag, isMediaDrag } from '../assetDrop';
import { importFigmaLink, isFigmaUrl, uploadFiles } from '../media';
import { newestFirst } from '../model/edit';
import { assetName } from '../panels/AssetsPanel';
import { toast, useProject } from '../store';


function SlotThumb({ asset }: { asset: Asset | undefined }) {
  const [failed, setFailed] = useState(false);
  const box = 'grid size-11 shrink-0 place-items-center overflow-hidden rounded bg-background';
  if (asset?.kind === 'lottie') {
    return (
      <div className={cn(box, 'text-muted-foreground')}>
        <SparklesIcon className="size-4" />
      </div>
    );
  }
  if (asset && !failed && asset.kind !== 'video' && asset.kind !== 'audio') {
    return (
      <div className={box}>
        <img src={assetUrl(asset.path)} alt="" onError={() => setFailed(true)} className="max-h-full max-w-full object-contain" />
      </div>
    );
  }
  if (asset?.kind === 'video' && !failed) {
    return (
      <div className={box}>
        <video
          src={assetUrl(asset.proxyPath ?? asset.path)}
          crossOrigin="anonymous"
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = Math.min(1, (e.currentTarget.duration || 2) / 2);
          }}
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      </div>
    );
  }
  return <div className={cn(box, 'text-muted-foreground')}>{asset?.kind === 'video' ? <VideoIcon className="size-4" /> : <ImageIcon className="size-4" />}</div>;
}

/**
 * A media slot (plate, phone screen, avatar): drop a file or a bin item on it, paste a Figma link into it, or click
 * to pick from the bin. The kind comes from the file type and from the slot.
 */
export function MediaSlot({
  assetId,
  kinds,
  onAssign,
  emptyLabel,
  detail,
  testId,
}: {
  assetId: string | undefined;
  kinds: Asset['kind'][];
  onAssign: (asset: Asset) => void;
  emptyLabel: string;
  /** extra line under the name (e.g. "Placeholder") */
  detail?: ReactNode;
  testId?: string;
}) {
  const project = useProject();
  const asset = project.assets.find((a) => a.id === assetId);
  const choices = newestFirst(project.assets.filter((a) => kinds.includes(a.kind)));
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const accept = (a: Asset) => {
    if (!kinds.includes(a.kind)) {
      toast(`${assetName(a)} is ${a.kind === 'video' || a.kind === 'lottie' ? `a ${a.kind}` : `an ${a.kind}`}; this slot takes ${kinds.join(' or ')}.`, 'error');
      return;
    }
    onAssign(a);
    setOpen(false);
  };
  const run = async (job: () => Promise<Asset | Asset[]>) => {
    setBusy(true);
    try {
      const result = await job();
      const first = Array.isArray(result) ? result[0] : result;
      if (first) accept(first);
    } catch (e) {
      toast((e as Error).message, 'error', 7000);
    } finally {
      setBusy(false);
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const fromBin = droppedAsset(e.dataTransfer);
    endAssetDrag();
    if (fromBin) accept(fromBin);
    else if (e.dataTransfer.files.length) void run(() => uploadFiles([e.dataTransfer.files[0]]));
  };
  const onPaste = (e: ClipboardEvent) => {
    const text = e.clipboardData.getData('text/plain');
    if (isFigmaUrl(text)) {
      e.preventDefault();
      void run(() => importFigmaLink(text));
    } else if (e.clipboardData.files.length) {
      e.preventDefault();
      void run(() => uploadFiles([e.clipboardData.files[0]]));
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId}
          onDragOver={(e) => {
            if (!isMediaDrag(e.dataTransfer)) return;
            e.preventDefault();
            e.stopPropagation();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          onPaste={onPaste}
          className={cn(
            'flex w-full min-w-0 items-center gap-2 rounded-md border border-transparent p-1 text-left hover:border-input hover:bg-muted/40',
            over && 'border-selection bg-selection/10',
          )}
          title="Drop a file, paste a Figma link, or click to choose"
        >
          <SlotThumb key={asset?.id ?? 'empty'} asset={asset} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={cn('truncate', !asset && 'text-muted-foreground')}>{asset ? assetName(asset) : emptyLabel}</span>
            <span className="truncate text-[11px] text-muted-foreground">{busy ? 'Importing…' : (detail ?? 'Click to choose or drop')}</span>
          </span>
          {busy ? <Spinner className="text-muted-foreground" /> : <ChevronsUpDownIcon className="size-3.5 shrink-0 text-muted-foreground" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-[320px] flex-col gap-1 p-1.5">
        <div className="max-h-[280px] overflow-y-auto" style={{ scrollbarGutter: 'stable' }}>
          {choices.length === 0 && <div className="px-2 py-3 text-center text-muted-foreground">Nothing in the bin yet</div>}
          {choices.map((a) => {
            const meta = a.durationSec
              ? `${a.id} · ${a.durationSec.toFixed(1)}s`
              : a.width && a.height
                ? `${a.id} · ${a.width}×${a.height}`
                : a.id;
            return (
              <button
                key={a.id}
                type="button"
                title={assetName(a)}
                className={cn('flex w-full items-center gap-2 rounded-md p-1 text-left hover:bg-muted', a.id === assetId && 'bg-selection/15')}
                onClick={() => accept(a)}
              >
                <SlotThumb asset={a} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-xs font-medium">{assetName(a)}</span>
                  <span className="truncate font-mono text-[10px] text-muted-foreground tabular-nums">{meta}</span>
                </span>
                {a.id === assetId && <CheckIcon className="size-3.5 shrink-0 text-selection" />}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1 border-t pt-1.5">
          <div className="relative flex-1">
            <LinkIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Paste a Figma link"
              className="h-7 pl-7"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && link.trim()) {
                  const url = link;
                  setLink('');
                  void run(() => importFigmaLink(url));
                }
              }}
            />
          </div>
          <button
            type="button"
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            title="Browse files"
            aria-label="Browse files"
            onClick={() => fileRef.current?.click()}
          >
            <UploadIcon className="size-3.5" />
          </button>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            accept={[
              'image/*',
              ...(kinds.includes('video') ? ['video/*', '.mov', '.mp4', '.m4v'] : []),
              ...(kinds.includes('lottie') ? ['.json', 'application/json'] : []),
            ].join(',')}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void run(() => uploadFiles([file]));
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
