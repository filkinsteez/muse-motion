# Editor Integration Guide — Photoreal WebGL 3D Phone (`kind: 'webgl3d'`)

The 3D phone is wired into `src/engine/schema.ts`, `src/engine/validate.ts`, and `src/compositions/beats/PhoneBeat.tsx` with full backward compatibility for existing `'placeholder'` and `'asset'` phone beats.

## Schema shape (`PhoneBeat['device']`)

```ts
export type Phone3DFinish = 'natural-titanium' | 'black-titanium' | 'silver' | 'desert-titanium';

export interface Phone3DTurn {
  yawStartDeg?: number;    // default -42 (3/4 entrance angle; negative reveals right rail, positive reveals left rail)
  yawEndDeg?: number;      // default 0   (settled dead front-on)
  pitchStartDeg?: number;  // default 18  (tilts up as phone rises from bottom to reveal USB-C rail)
  pitchEndDeg?: number;    // default 0
  rollStartDeg?: number;   // default -6
  rollEndDeg?: number;     // default 0
  holdFloatDeg?: number;   // default 0   (set 1–2 for subtle deterministic live parallax float during hold)
}

export interface WebGL3DDevice {
  kind: 'webgl3d';
  finish?: Phone3DFinish;       // default 'natural-titanium'
  modelAsset?: string;          // optional asset id pointing to a .glb model (drop-in replacement)
  screenMeshName?: string;      // optional mesh/material name override (auto-detects /screen|display|oled|lcd/i)
  turn?: Phone3DTurn;
}
```

## Exact fields to add to `src/editor/inspector/PhoneInspector.tsx`

1. **Device mode selector (2D vs 3D)**:
   - Extend the existing `Device` dropdown / segmented control to offer:
     - `3D Studio Phone (WebGL)` → `{ kind: 'webgl3d', finish: 'natural-titanium' }`
     - `2D Placeholder` → `{ kind: 'placeholder' }`
     - Each `asset.kind === 'device'` entry → `{ kind: 'asset', asset: asset.id }`
   - Read current value safely: `beat.device.kind === 'webgl3d' ? 'webgl3d' : beat.device.kind === 'asset' ? beat.device.asset : 'placeholder'`.

2. **When `beat.device.kind === 'webgl3d'`**, render a compact sub-section:
   - **Finish** (`select` or 4 color swatches from `FINISH_PRESETS` in `src/compositions/device3d/specs.ts`):
     - `'natural-titanium'` (`#bcb6ab`, "Natural Titanium")
     - `'silver'` (`#e3e5e8`, "Silver / White Titanium")
     - `'black-titanium'` (`#3d3f44`, "Black Titanium")
     - `'desert-titanium'` (`#cfb89b`, "Desert Titanium")
   - **Entrance 3D Turn** (collapsible or inline compact number fields, optional — defaults from `DEFAULT_TURN` in `specs.ts`):
     - `Yaw (°)`: `turn.yawStartDeg` (default `-42`, range `-45..45`) → `turn.yawEndDeg` (default `0`)
     - `Pitch (°)`: `turn.pitchStartDeg` (default `18`, range `-30..30`) → `turn.pitchEndDeg` (default `0`)
     - `Roll (°)`: `turn.rollStartDeg` (default `-6`, range `-15..15`) → `turn.rollEndDeg` (default `0`)
     - `Hold float (°)`: `turn.holdFloatDeg` (default `0`, range `0..4`, step `0.5`)
   - **Custom 3D Model (.glb)** (optional drop-in replacement):
     - Asset picker filtering `project.assets` for `.glb` / `.gltf` files (`modelAsset?: string`, with `"Procedural Titanium Phone (built-in)"` as `undefined`).
     - Optional text field `Screen mesh name` (`screenMeshName?: string`, placeholder `"Auto-detect (screen/display/oled/lcd)"`), shown only when `modelAsset` is set.
   - **Also update `src/editor/model/edit.ts`** (`assetUsages` / `replaceAssetRef`) to check `b.device.kind === 'webgl3d' && b.device.modelAsset === assetId` so deleting/replacing a `.glb` asset warns cleanly.

## Dropping in a custom `.glb` model later

1. Put the `.glb` file in `assets/devices/<name>.glb` and add an `Asset` entry to `project.assets` (`kind: 'device'`, `path: 'assets/devices/<name>.glb'`, `source: { type: 'file' }`).
2. Set `beat.device` to `{ kind: 'webgl3d', modelAsset: '<asset-id>' }` (plus optional `screenMeshName` if the display mesh isn't named with `screen`, `display`, `oled`, or `lcd`).
3. `glbLoader.ts` automatically normalizes height & origin to match `phoneRestRect`, applies the Apple-style studio HDRI environment map, and binds all screen types (`image`, `video`, `thread`, `placeholder`) to the detected display mesh.
