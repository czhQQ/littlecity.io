import type * as THREE from 'three';
import type { Edit } from '@/core/world';
import { CELL_H, SEA_Y, SIZE_X, keyX, keyY, keyZ } from '@/core/grid';
import { createTownView, type TownView } from '@/render';
import { clampPose, frameOf, panPose, project, samePose } from '@/render/camera';
import { createGovernor } from '@/render/quality';
import { createLife, type Life } from '@/life/runtime';
import { createSignals } from '@/life/signals';
import type { ShapePlan, DressingPlan } from '@/resolve/plan';
import { createOverlay } from './render-overlay';
import { createFlightControls } from './render-flight';
import { createTownMischief } from './render-mischief';
import { isTapTap } from './target';
import { chooseTownDepth, type DepthPreference } from '../taptap/depth-check';

/** The real GL context stays with the screen canvas. The town expects CSS-pixel layout bounds. */
function layoutCanvas(native: HTMLCanvasElement, size: { width: number; height: number }): HTMLCanvasElement {
  return {
    get width() { return native.width; },
    set width(value: number) { if (native.width !== value) native.width = value; },
    get height() { return native.height; },
    set height(value: number) { if (native.height !== value) native.height = value; },
    get clientWidth() { return size.width; },
    get clientHeight() { return size.height; },
    getBoundingClientRect() {
      return { left: 0, top: 0, x: 0, y: 0, width: size.width, height: size.height, right: size.width, bottom: size.height };
    },
    getContext: native.getContext.bind(native),
    addEventListener: native.addEventListener?.bind(native) ?? (() => {}),
    removeEventListener: native.removeEventListener?.bind(native) ?? (() => {}),
  } as unknown as HTMLCanvasElement;
}

export function createWechatRenderer(native: HTMLCanvasElement, width: number, height: number, dpr: number,
  device?: {brand?:string; model?:string}, preference?: DepthPreference) {
  const size = { width, height };
  const gl = native.getContext('webgl2');
  if (!gl) throw new Error('WebGL 2 unavailable');
  const nativeDepth = isTapTap ? chooseTownDepth(gl,device,preference) : undefined;
  const maxSide = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 2048);
  const viewportLimits = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null;
  const maxWidth = Math.min(maxSide, viewportLimits?.[0] || maxSide);
  const maxHeight = Math.min(maxSide, viewportLimits?.[1] || maxSide);
  const maxDisplayPixels = 4 * 1024 * 1024;
  // Budget the scene independently of the device-density HUD. The compatibility
  // path starts one level down because it draws an extra visibility pass.
  const townBudgets = [720 * 1280, 540 * 960, 432 * 768, 360 * 640];
  let qualityLevel = nativeDepth === 'compatibility' ? 1 : 0;
  // At 19 ms the game is nearing 50 fps. The governor waits for sustained
  // pressure and trials a sharper level again after the frame cadence settles.
  const governor = isTapTap ? createGovernor(townBudgets.length, qualityLevel, undefined, 19,
    { window: 800, settle: 650, waitForMotion: 800, slowShare: 0.05 }) : null;
  const displayPixelRatio = (w: number, h: number) => Math.min(
    Number.isFinite(dpr) && dpr > 0 ? dpr : 1,
    Math.sqrt(maxDisplayPixels / (w * h)),
    maxWidth / w,
    maxHeight / h,
  );
  const townPixelRatio = (w: number, h: number) =>
    Math.min(displayPixelRatio(w, h), Math.sqrt(townBudgets[qualityLevel]! / (w * h)));
  const view = createTownView(layoutCanvas(native, size), {
    nativeDepth,
    outputPixelRatio: isTapTap ? townPixelRatio : displayPixelRatio,
    displayPixelRatio: isTapTap ? displayPixelRatio : undefined,
  });
  const handles = globalThis as typeof globalThis & {
    __lcRenderer: THREE.WebGLRenderer;
    __lc?: { view?: TownView };
  };
  const overlay = createOverlay(handles.__lcRenderer);
  // Crowd facing, visible activity and weather systems consult the current camera here.
  const context = handles.__lc ??= {};
  context.view = view;
  const flight = createFlightControls(view);
  const opening = view.getCamera();
  let lastCamera = opening;
  let shape: ShapePlan | null = null;
  let seed: number | null = null;
  let signals = createSignals(0);
  let life: Life | null = null;
  let dressedThisFrame = false;
  let priorTownWorkMs = 0;
  let townMoved = false;
  const acts = createTownMischief(view, () => shape);
  const mischief = acts.director;

  function home() {
    if (!shape) return;
    const frame = frameOf({ ...opening, zoom: 1 }, width, height);
    const scale = height / (2 * frame.halfH);
    const rx = scale * (Math.abs(frame.right[0]) + Math.abs(frame.right[2])) * 0.5;
    const ry = scale * (Math.abs(frame.up[0]) + Math.abs(frame.up[2])) * 0.5;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    // In orthographic projection a column's four corners extend by the same
    // half-cell on either side. Include roofs and tree crowns above the grid.
    function column(x: number, z: number, low: number, high: number) {
      const [cx, near] = project(frame, [x + 0.5, low, z + 0.5], width, height);
      left = Math.min(left, cx - rx);
      right = Math.max(right, cx + rx);
      bottom = Math.max(bottom, near + ry);
      top = Math.min(top, near - ry - (high - low) * frame.up[1] * scale);
    }
    const hills = shape.terrain.height;
    for (let i = 0; i < hills.length; i++) {
      if (hills[i]! > 0) column(i % SIZE_X, Math.floor(i / SIZE_X), SEA_Y, hills[i]! * CELL_H);
    }
    for (const cell of shape.world.blocks.keys()) column(keyX(cell), keyZ(cell), keyY(cell)*CELL_H, (keyY(cell)+1)*CELL_H+1.6);
    for (const cell of shape.world.floors.keys()) column(keyX(cell), keyZ(cell), keyY(cell)*CELL_H, keyY(cell)*CELL_H+0.1);
    for (const edge of shape.world.edges.keys()) {
      const cell = Math.floor(edge/2);
      column(keyX(cell), keyZ(cell), keyY(cell)*CELL_H, (keyY(cell)+1)*CELL_H);
    }
    if (!Number.isFinite(top)) {
      // Even an entirely excavated map can be resumed and rebuilt.
      column(0, 0, SEA_Y, SEA_Y);
      column(SIZE_X-1, 0, SEA_Y, SEA_Y);
      column(0, SIZE_X-1, SEA_Y, SEA_Y);
      column(SIZE_X-1, SIZE_X-1, SEA_Y, SEA_Y);
    }
    const safeTop = Math.min(88, height*0.15), safeBottom = Math.min(210, height*0.31);
    const safeHeight = height-safeTop-safeBottom, safeWidth = width*0.9;
    const zoom = Math.min(safeWidth / Math.max(1, right-left), safeHeight / Math.max(1, bottom-top), 2.5);
    const pose = clampPose({...opening, zoom}, width/height);
    const centerX = (left+right-width)*pose.zoom/2;
    const centerY = (top+bottom-height)*pose.zoom/2;
    view.setCamera(panPose(pose, -centerX, (safeTop-safeBottom)/2-centerY, width, height));
  }
  function reset(nextSeed: number) {
    const { holding, seasonHolding, weatherHolding } = signals;
    acts.hand.drop();
    acts.hand.hoverEnd();
    flight.enable(false);
    view.setGhost(null);
    mischief.detach();
    life?.dispose();
    seed = nextSeed;
    shape = null;
    dressedThisFrame = false;
    signals = createSignals(nextSeed);
    signals.hold(holding);
    if (seasonHolding !== 'run') signals.holdSeason(seasonHolding);
    if (weatherHolding !== 'auto') signals.holdWeather(weatherHolding);
    life = createLife(view.stage, signals);
  }
  function show(next: ShapePlan, landed: Edit | null = null, more?: readonly Edit[]) {
    if (next.world.seed !== seed) reset(next.world.seed);
    const firstShape = shape === null;
    shape = next;
    if (firstShape) home();
    flight.town(next, null);
    view.setTown(next, null, { spread: mischief.busy || (landed !== null ? 'waiting' : false) });
    life!.sync({ shape: next, dressing: null });
    function landedSignal(e: Edit) {
      if (e.type === 'placeBlock') signals.emit('blockLanded', e.cell);
      if (e.type === 'eraseBlock') signals.emit('blockRemoved', e.cell);
    }
    if (landed) landedSignal(landed);
    if (landed) townMoved = true;
    more?.forEach(landedSignal);
  }
  function dress(town: { shape: ShapePlan; dressing: DressingPlan }, sliced = false) {
    if (town.shape !== shape) return;
    view.setDressing(town.dressing);
    life?.sync(town);
    view.drawSeen?.(sliced ? 4 : undefined);
    flight.town(town.shape, town.dressing);
    dressedThisFrame = true;
  }
  function frame(seconds: number, gapMs: number, townWorkMs: number) {
    const dt = signals.advance(seconds);
    flight.frame(seconds);
    const eye = view.getEyeCamera();
    const camera = view.getCamera();
    if (governor && gapMs > 0 && view.started?.() !== false) {
      const moving = townMoved || !!eye || !samePose(lastCamera, camera);
      // The gap ends here, so it includes the previous frame's CPU work. Quiet
      // frames between growth steps still measure the real cost of drawing the town.
      const next = governor.frame(gapMs, moving, priorTownWorkMs >= 5, priorTownWorkMs);
      if (next !== null) {
        const prior = townPixelRatio(width, height);
        qualityLevel = next;
        if (townPixelRatio(width, height) !== prior) view.resize(width, height);
      }
    }
    lastCamera = camera;
    townMoved = false;
    priorTownWorkMs = townWorkMs;
    mischief.camera = eye ? { yaw: eye.yaw, pitch: -eye.pitch } : { yaw: camera.yaw, pitch: camera.pitch };
    mischief.holdEdits = dressedThisFrame;
    try {
      life?.update(dt);
      mischief.flush();
    } finally {
      dressedThisFrame = false;
      mischief.holdEdits = false;
    }
    view.render(signals);
  }
  return {
    view, nativeDepth, reset, show, dress, home, frame,
    mischief,
    mischiefTool: acts.use,
    undoMischief: acts.undo,
    hand: acts.hand,
    get signals() { return signals; },
    get flying() { return flight.active; },
    fly: flight.enable,
    flyLook: flight.look,
    flyMove: flight.move,
    overlay: overlay.draw,
    resize(w: number, h: number, devicePixelRatio = dpr) {
      const nextWidth = Math.max(1, w), nextHeight = Math.max(1, h);
      if (width === nextWidth && height === nextHeight && dpr === devicePixelRatio) return;
      width = size.width = nextWidth;
      height = size.height = nextHeight;
      dpr = devicePixelRatio;
      view.resize(width, height);
    },
    dispose() {
      acts.hand.drop();
      mischief.detach();
      mischief.connect(null);
      life?.dispose();
      overlay.dispose();
      view.dispose();
      if (context.view === view) delete context.view;
    },
  };
}
