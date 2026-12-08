# Editor UI → shadcn/ui migration guide

For the Editor worker. The foundation is in place: Tailwind CSS v4.3, shadcn/ui (Radix primitives, `radix-mira` style:
compact, neutral, dark only), lucide icons, and a stylesheet that can't touch the video composition. This guide covers
how to switch the editor over without breaking the "preview = export" guarantee.

**Reference implementation:** `dev/ui-kit.html` (code in `src/ui/dev/kit.tsx`) lays out every component the way the
editor is laid out, around a stage that mounts the real `<Composition/>`. Open it on your Vite port, e.g.
`http://127.0.0.1:5206/dev/ui-kit.html?frame=80`.

## What exists

| Path | What |
| --- | --- |
| `src/ui/editor.css` | The only Tailwind entry. Theme tokens, scoped preflight, shadcn base styles, scoped utilities. |
| `src/components/ui/*` | 29 shadcn components: button, button-group, input, input-group, textarea, label, field, select, slider, switch, checkbox, toggle, toggle-group, tabs, dialog, dropdown-menu, context-menu, popover, tooltip, scroll-area, separator, badge (plus `warning`, `success`, `info`, `selection` variants), card, resizable, sonner (fixed to dark), command, kbd, empty, spinner. |
| `src/lib/utils.ts` | `cn()` (re-exports shadcn's `cn` package; generated components import it from `"cn"` directly). |
| `components.json` | shadcn CLI config. Add components with `npx shadcn add <name>` (the CLI is pinned in devDependencies). |
| `@/` alias | `@/*` → `src/*` in `tsconfig.json`, `vite.config.ts`, and `vitest.config.ts`. The generated components need it; your own files can keep relative imports. |

Adding a component: the CLI runs `npm install`, so hold the npm mutex
(`until mkdir .npm-lock 2>/dev/null; do sleep 5; done; npx shadcn add collapsible; rmdir .npm-lock`), then check that it
didn't edit `src/ui/editor.css`. In particular it must never add `@import "tailwindcss"` there.

## Wire it up

1. `src/editor/main.tsx`:

   ```tsx
   import '../ui/editor.css';
   import { TooltipProvider } from '../components/ui/tooltip';
   import { Toaster } from '../components/ui/sonner';

   document.body.classList.add('editor-ui');

   createRoot(container).render(
     <StrictMode>
       <TooltipProvider delayDuration={300}>
         <App />
         <Toaster position="bottom-center" />
       </TooltipProvider>
     </StrictMode>,
   );
   ```

   Or put `class="editor-ui"` on `<body>` in `index.html`. It must be `<body>`:
   - Not `<html>`: `editor-ui` sets the base text size to 12px, and on the root element that would shrink `rem`, which is
     Tailwind's spacing unit. The stylesheet guards against this, but then your base text stays 16px.
   - Not an inner div: Radix renders dialogs, menus, popovers, selects, and tooltips in portals appended to `<body>`.
     Outside `.editor-ui` they'd get no tokens, no preflight, and no utilities.

2. Utilities apply to descendants of `.editor-ui`, not to the element itself. Put layout classes on the app's root div,
   not on `<body>`.

3. Retire the old global CSS in `src/editor/editor.module.css`: the `html, body, #root` rule (keep only
   `height: 100%; overflow: hidden` if you still need it), `.app`'s font and color (the stylesheet sets
   Inter, 12px/1.5, `--foreground`, antialiasing, `color-scheme: dark`), the `.app button, .app input…` reset (preflight
   covers it), and `.stageReset`. Then delete the module as panels move over.

## Keeping the preview identical to the export (read this)

`editor.css` puts every element-matching rule inside `@scope (.editor-ui) to (.muse-composition)`. The composition root
(`src/compositions/Composition.tsx`) carries the `muse-composition` class, so nothing from the stylesheet can select it
or anything inside it. That covers preflight's `img { max-width: 100% }`, `box-sizing`, and margin resets; shadcn's
`* { border-color }`; and utilities with descendant selectors such as `[&_svg]:size-4`. The root also pins every
inherited property the UI can set (color, font size, line height, letter spacing, font smoothing, color scheme…) to the
values render.html computes, and sets `lang`.

Rules:

- **No unscoped CSS.** New global rules go inside the existing `@scope` blocks in `editor.css`. Never add
  `@import "tailwindcss"` or a bare `* {}`, `img {}`, or `body {}` rule anywhere. The parity check's `unscoped` control
  shows what that breaks.
- **No classes inside compositions.** `src/compositions/**` stays inline-styles-only; render.html loads no Tailwind.
- **Mount the composition the way `Stage.tsx` does now**: inside an absolutely positioned wrapper, scaled with
  `transform`. Being out of flow stops `text-decoration` on ancestors from propagating into the preview. Don't use CSS
  `zoom`. The old `.stageReset { all: initial }` wrapper is no longer needed. It also resets Chromium's `-webkit-locale`,
  so drop it.
- Pointer and cursor properties still inherit into the preview on purpose (`pointer-events: none` on the stage keeps
  working).
- **Run the parity check after touching `editor.css`, `index.html`, or the stage:**
  `npx tsx src/ui/dev/parity-check.ts --url http://127.0.0.1:5206` (reuses your running Vite; `--port <free port>`
  starts its own), or `MUSE_SMOKE=1 npx vitest run src/ui/dev/parity.smoke.test.ts`.
  It renders the same frames through render.html and through `dev/ui-parity.html` (this stylesheet, `editor-ui` on
  `<body>` and a wrapper, dark color scheme). It diffs every pixel and every computed style in the composition.

## Layout

Replace the hand-rolled `Splitter` and the `panels` sizes in the store with resizable panels (react-resizable-panels
v4: numeric sizes are pixels, unitless strings are percentages):

```tsx
const layout = useDefaultLayout({ id: 'editor-main', storage: localStorage });

<div className="fixed inset-0 flex flex-col">
  <TopBar />                                    {/* h-10 border-b */}
  <ResizablePanelGroup id="editor-main" orientation="horizontal" className="min-h-0 flex-1"
    defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
    <ResizablePanel id="left" defaultSize={300} minSize={240} maxSize={560}><LeftPanel /></ResizablePanel>
    <ResizableHandle />
    <ResizablePanel id="center" minSize={320}>
      <ResizablePanelGroup orientation="vertical">
        <ResizablePanel id="stage" minSize={200} className="flex flex-col">
          <StageToolbar /><Stage /><Transport />
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="timeline" defaultSize={210} minSize={120} maxSize={560}><Timeline /></ResizablePanel>
      </ResizablePanelGroup>
    </ResizablePanel>
    <ResizableHandle />
    <ResizablePanel id="right" defaultSize={420} minSize={340} maxSize={760}><RightPanel /></ResizablePanel>
  </ResizablePanelGroup>
</div>
```

Panels scroll with `ScrollArea` (`<ScrollArea className="h-full">`) instead of the `.scroll` class.

## Toasts → sonner

Delete `src/editor/ui/Toasts.tsx` and the `toasts` state. Keep the `toast()` signature in `store.ts` (about 30 call
sites) and back it with sonner:

```ts
import { toast as sonner } from 'sonner';

export function toast(message: string, tone: Toast['tone'] = 'info', ms = 3200): void {
  const options = { duration: ms };
  if (tone === 'error') sonner.error(message, options);
  else if (tone === 'success') sonner.success(message, options);
  else sonner.info(message, options);
}
```

Render `<Toaster />` once (see "Wire it up"). Tests that looked for `[data-testid="toast"]` should look for
`[data-sonner-toast]`.

## Theme: `src/editor/theme.ts` → tokens

Chrome colors become Tailwind classes backed by the CSS variables in `editor.css`. Data colors (playhead, zones,
screen overlay, `SPEAKER_COLORS`, `BEAT_COLORS`) aren't chrome; keep them in `theme.ts` for inline styles.

| theme.ts | Use |
| --- | --- |
| `C.bg0` | `bg-background` |
| `C.bg1`, `C.bg2` | `bg-sidebar` for panels; `bg-card` / `bg-popover` for raised surfaces |
| `C.bg3`, `C.bg4` | `bg-muted`, `bg-secondary`, hover: `bg-accent` |
| `C.border`, `C.borderStrong` | `border` (uses `--border`), `border-input` |
| `C.text`, `C.textDim`, `C.textFaint` | `text-foreground`, `text-muted-foreground`, `text-muted-foreground/70` |
| `C.accent`, `C.accentSoft`, `C.accentLine` | `text-selection`, `bg-selection/15`, `border-selection/55` (selection, active rows, playhead-adjacent UI) |
| `C.warn` / `warnSoft`, `C.error` / `errorSoft`, `C.info`, `C.ok` | `text-warning` / `bg-warning/15`, `text-destructive` / `bg-destructive/15`, `text-info`, `text-success` |
| `panelTitle` | `text-[11px] font-semibold tracking-wide uppercase text-muted-foreground` |
| `mono`, `FONT_MONO` | `font-mono tabular-nums` |
| `hint` | `FieldDescription`, or `text-[11px] leading-snug text-muted-foreground` |

Density: Mira controls are 28px tall (`h-7`), `sm` 24px, `xs` 20px, with 12px text (`text-xs/relaxed`). The old
editor used 26/22px. Icons size themselves inside buttons; don't pass sizes.

## Controls: `src/editor/ui/controls.tsx` → components

| Old | New |
| --- | --- |
| `Button variant="primary"` | `Button` (default variant) |
| `Button` (default) | `Button variant="outline"` (or `secondary`) |
| `Button variant="ghost"` | `Button variant="ghost"` |
| `Button variant="danger"` | `Button variant="destructive"` |
| `size="md"` / `size="sm"`, icon-only | `size="default"` / `size="sm"`; icon-only: `size="icon"` / `"icon-sm"` / `"icon-xs"` |
| `icon="plus"` prop | lucide child: `<Button><PlusIcon data-icon="inline-start" /> Add</Button>` |
| `active` | a `Toggle` (`pressed` / `onPressedChange`), or `aria-pressed` with `aria-pressed:bg-accent` |
| `IconButton title=…` | `Tooltip` > `TooltipTrigger asChild` > `Button variant="ghost" size="icon-sm" aria-label=…` |
| `TextInput` | `Input` with `onChange={(e) => onChange(e.target.value)}`; `override` → `className={cn(override && 'border-warning/50')}` |
| `CommitInput` | Keep the commit-on-blur/Enter/Escape logic as a thin wrapper that renders `Input` |
| `TextArea` (JS autosize) | `Textarea`: grows with `field-sizing: content` in Chromium. Keep the JS autosize if Safari matters |
| `NumberInput` (drag-scrub, ↑/↓, suffix) | Keep the behavior; render `InputGroup` > `InputGroupInput` + `InputGroupAddon align="inline-end"` for the suffix |
| `FramesInput` | Unchanged wrapper around the new `NumberInput` |
| `Select` (native) | `Select` > `SelectTrigger` (`size="sm"` in dense rows) > `SelectValue placeholder=…`, `SelectContent` > `SelectItem`. Radix items can't use `value=""`; map "none" to `undefined` |
| `Checkbox label=…` | `Field orientation="horizontal"` > `Checkbox` (`onCheckedChange={(v) => onChange(v === true)}`) + `FieldLabel` |
| `ColorInput` | `Popover` with a swatch `Button` trigger; inside, a hex `Input` (keep `normalizeHex`) and optionally the native color input |
| `Segmented` | `ToggleGroup type="single" variant="outline" size="sm" spacing={0}`. `onValueChange` reports `''` when the active item is clicked again; ignore it |
| `Tabs` | `Tabs` > `TabsList variant="line"` > `TabsTrigger` (badge as a child; `data-testid` passes through). Put the `right` slot next to the list in a flex row |
| `Badge tone=…` | `Badge variant=…`: neutral → `secondary`, accent → `selection`, warn → `warning`, error → `destructive`, ok → `success`, info → `info` |
| `Hint` | `FieldDescription` |
| `Kbd` | `Kbd` (`KbdGroup` for chords) |

## Layout helpers: `src/editor/ui/layout.tsx` → components

| Old | New |
| --- | --- |
| `Section` (collapsible, persisted) | Keep the persistence. Build the header and body on `Collapsible` (`npx shadcn add collapsible`); header classes: `h-[30px] px-3 text-[11px] font-semibold tracking-wide uppercase text-muted-foreground hover:text-foreground` |
| `Field label hint labelWidth` | `Field orientation="horizontal"` > `FieldLabel className="w-[92px] flex-none! text-muted-foreground"` + control; `hint` → `FieldDescription` |
| `Row` | `<div className="flex min-w-0 items-center gap-1.5">` |
| `Empty` | `Empty` > `EmptyHeader` > `EmptyTitle` / `EmptyDescription` (+ `EmptyMedia variant="icon"`) |
| `Modal` | `Dialog open onOpenChange={(open) => !open && onClose()}` > `DialogContent className="sm:max-w-[560px]" data-testid={testId}` > `DialogHeader` > `DialogTitle`; scrollable body: `max-h-[70vh] overflow-y-auto`; `footer` → `DialogFooter`. Escape and outside click are built in |
| `Splitter` | `ResizableHandle` (see Layout) |
| `ErrorBoundary` | Keep the class; restyle the fallback with `rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive` |
| `.spin` icon | `Spinner` |

## Gotchas

- `dark:` variants are always on inside `.editor-ui` (the UI is dark only). There is no light palette.
- Tailwind only scans `index.html`, `src/editor`, `src/components`, `src/lib`, and `src/ui`. If you write classes
  somewhere else, add an `@source` line to `editor.css`.
- `next-themes` was installed by the shadcn CLI for sonner but isn't used: `sonner.tsx` is fixed to the dark theme. It
  can be uninstalled.
- Re-running `npx shadcn add badge --overwrite` drops the extra badge variants; `npx shadcn add sonner --overwrite`
  brings back `next-themes`.
- Preview mode isn't byte-identical to the export for images. `useImageReady` only requests `img.decode()` in render
  mode, so in preview Chromium can rasterize a downscaled image through another path. The parity check measured up to
  61 levels off on the payoff screen image and 14 on thread avatars. CSS has nothing to do with it; requesting the
  decode in every mode (holding readiness only in render mode) brings it to at most 1 level. That fix belongs to
  `src/engine/media/useImageReady.ts`.
