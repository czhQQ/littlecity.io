import { createAutosave, type Autosave } from '@/app/autosave';
import { createGame, type Game, type GameEvents } from '@/app/game';
import { columnIndex, keyX, keyZ } from '@/core/grid';
import type { Vec3 } from '@/core/mat4';
import type { Terrain, World } from '@/core/world';
import { hash } from '@/core/rand';
import { BUILDING_GROUPS } from '@/guide/collection';
import { ENTRIES, GROUPS } from '@/guide/entries';
import { contentsOf, holds } from '@/guide/proof';
import { say, setKindNames, setLanguage, t } from '@/i18n';
import zh from '@/i18n/locales/zh.json';
import type { TimeHold } from '@/life/api';
import type { SeasonHold, WeatherHold } from '@/life/season';
import type { DressingPlan } from '@/resolve/plan';
import type { TownView } from '@/render/api';
import { findIsland, ISLAND_KINDS, type IslandKind } from '@/terrain/kinds';
import { generateTerrain, initialWorld, NEW_ISLAND_GEN, terrainOf } from '@/terrain/terrain';
import { CHARACTERS, type Character } from '@/townmaker/character';
import { planTown, type GrownTown } from '@/townmaker';
import { findIslandForTown, planKind } from '@/townmaker/kinds';
import { planErase, planUse, type ToolState } from '@/ui/actions';
import { createGrowth, dressDue } from '@/ui/growth';
import { growthOf, planRun } from '@/ui/length';
import type { Pick as PickedFace } from '@/ui/pick';
import { isLandTool, isMischiefTool, trayItem, type ItemId } from '@/ui/pieces';
import { createCollector, type Collector } from '@/ui/unlock';
import { encodeTown, readTownFile } from '@/world/save';
import { createTownShelf, type StorageApi } from './model-storage';
import { isTapTap, savePrefix } from './target';

const PREFS = savePrefix + 'settings.v1';
const grownNames: Record<Character, string> = {
  harbour: '海港小镇', marble: '大理石之城', castle: '城堡小镇', market: '集市小镇',
  river: '河畔小镇', farming: '农耕村庄', hill: '山丘小镇', gardens: '花园小镇',
};

export interface Settings {
  music: boolean;
  sound: boolean;
  rebuild: boolean;
  raiders: boolean;
  time: TimeHold;
  season: SeasonHold;
  weather: WeatherHold;
}
const defaults: Settings = { music: true, sound: true, rebuild: true, raiders: false, time: 'run', season: 'run', weather: 'auto' };
const options = {
  time: ['run', 'day', 'dawn', 'dusk', 'night'],
  season: ['run', 'spring', 'summer', 'autumn', 'winter', 'festival'],
  weather: ['auto', 'clear', 'cloudy', 'rain', 'storm', 'fog', 'wind', 'snow'],
};
function validSetting<K extends keyof Settings>(key: K, value: unknown): value is Settings[K] {
  if (key === 'time' || key === 'season' || key === 'weather') return options[key as keyof typeof options].includes(String(value));
  return Object.prototype.hasOwnProperty.call(defaults, key) && typeof value === 'boolean';
}

export interface ModelEvents extends Partial<GameEvents> {
  prepareDrawing?: TownView['prepareTown'];
  notice?(message: string): void;
  /** Reset the old stage (including autonomous edits) before the new shape appears. */
  opened?(seed: number): void;
}
type HeldTool = Omit<ToolState, 'item'> & { item: ItemId | 'idle'; length: number };
const seed = () => hash(Date.now() | 0, 'island', Math.floor(Math.random() * 0x7fffffff)) | 0;
function islandStart(id: number, terrain = generateTerrain(id, NEW_ISLAND_GEN)) {
  return { terrain, world: initialWorld(id, terrain, NEW_ISLAND_GEN) };
}
const resume = (world: World) => ({ world, terrain: terrainOf(world) });
const nextTask = () => new Promise<void>((done) => setTimeout(done, 0));
async function search<T>(generator: Generator<void, T>) {
  for (;;) {
    await nextTask();
    const step = generator.next();
    if (step.done) return step.value;
  }
}

export function createModel(wx: StorageApi, events: ModelEvents = {}) {
  setLanguage('zh', zh);
  setKindNames((name) => trayItem(name as ItemId).label);
  const notice = (s: string) => events.notice?.(s);
  const changed = () => events.changed?.();
  const storage = {
    getItem(key: string) { const raw = wx.getStorageSync(key); return typeof raw === 'string' && raw ? raw : null; },
    setItem(key: string, value: string) { wx.setStorageSync(key, value); },
    removeItem(key: string) { wx.removeStorageSync(key); },
  };
  const settings = { ...defaults };
  try {
    const raw = JSON.parse(storage.getItem(PREFS) ?? '{}');
    for (const key of Object.keys(defaults) as (keyof Settings)[]) {
      if (raw && validSetting(key, raw[key])) Object.assign(settings, { [key]: raw[key] });
    }
  } catch { /* The town and its settings are independent. */ }

  const shelf = createTownShelf(wx, notice);
  const initial = shelf.takeInitial();
  const start = initial ? resume(initial) : islandStart(seed());
  let welcome = false;
  try { welcome = !initial && storage.getItem('lc:welcomed') !== '1'; } catch { /* A saved town takes precedence. */ }
  let firstFrame: number | null = null;
  const dismissWelcome = () => {
    if (!welcome) return;
    welcome = false;
    try { storage.setItem('lc:welcomed', '1'); } catch { /* For this visit only. */ }
  };
  let autosave: Autosave | undefined;
  let collector: Collector | undefined;
  let dressing: DressingPlan | null = null;
  let oldGuide: ReturnType<typeof guideRows> | null = null;
  let lastDressed = -Infinity;
  let lastGrowthEdit = -Infinity;
  let growthDressing = false;
  let handDressing: 'firstFrame' | 'resolving' | undefined;
  let resolvedHandTown: ReturnType<Game['poll']> = null;
  function handChanged(changed: boolean): boolean {
    if (isTapTap && changed) handDressing = 'firstFrame';
    return changed;
  }
  const game = createGame(start, {
    show(shape, landed, more) {
      growthDressing = false;
      if (resolvedHandTown?.shape !== shape) { handDressing = undefined; resolvedHandTown = null; }
      oldGuide = null;
      dressing = null;
      collector?.changed(shape);
      events.show?.(shape, landed, more);
    },
    changed() { autosave?.schedule(); changed(); },
  });
  // A town file can contain edited land. Check its original tree population
  // on the same island, and treat even a cleared opening grove as a hand edit.
  let initialTrees: World | undefined;
  const worthKeeping = () => {
    const w = game.world;
    if (w.terrainEdits?.size || w.floors.size || w.edges.size) return true;
    if (!initialTrees) {
      const gen = w.terrainGen ?? 1;
      initialTrees = initialWorld(w.seed, game.terrain, gen);
    }
    if (w.blocks.size !== initialTrees.blocks.size) return true;
    for (const [cell, block] of w.blocks) {
      const tree = initialTrees.blocks.get(cell);
      if (!tree || block.kind !== tree.kind || block.color !== tree.color || block.ruin !== tree.ruin) return true;
    }
    return false;
  };
  autosave = createAutosave({
    storage, world: () => game.world, write: (w) => shelf.save(w, worthKeeping),
    onFail: () => notice('本机暂时无法保存进度。可以复制小镇代码备份。'),
  });
  if (!initial) autosave.schedule();
  collector = createCollector({
    storage, shape: game.shape, enabled: true,
    unlocked(entries) {
      oldGuide = null;
      notice('新发现 · ' + entries.map(({ entry }) => t(entry.name)).join('、'));
    },
  });
  const hand = collector;
  const tool: HeldTool = { item: 'auto', swatch: 'auto', style: 0, brush: 1, length: 1 };
  let grownWorld: World | null = null;
  let shown: Character[] = [];
  let searching = false;
  let levelHeight: number | undefined;
  let stroke = false;
  const growth = createGrowth(game, { stageRuns: isTapTap, prepareDrawing: events.prepareDrawing, onDone: () => { grownWorld = game.world; changed(); } });
  const endStroke = () => {
    if (stroke) game.end();
    stroke = false;
    levelHeight = undefined;
  };
  const flush = () => autosave!.flush();
  const canLeave = () => {
    dismissWelcome();
    endStroke();
    growth.stop();
    if (flush()) return true;
    notice('小镇还未保存，请先复制小镇代码再切换。');
    return false;
  };
  const restart = (next: { world: World; terrain: Terrain }) => {
    initialTrees = undefined;
    grownWorld = null;
    lastDressed = -Infinity;
    events.opened?.(next.world.seed);
    game.restart(next);
  };
  const fresh = (id: number, terrain?: Terrain): boolean => {
    // An island search may have yielded while the old town was mending itself.
    if (!canLeave()) return false;
    shelf.detach();
    restart(islandStart(id, terrain));
    return true;
  };
  async function runPlan(work: () => Promise<boolean>): Promise<boolean> {
    if (searching) return false;
    searching = true;
    changed();
    try { await nextTask(); return await work(); }
    finally { searching = false; changed(); }
  }
  function guideRows() {
    const contents = contentsOf(game.shape, dressing);
    return ENTRIES.map((entry) => {
      const present = holds(entry.proof, contents) === true;
      const buildable = BUILDING_GROUPS.has(entry.group);
      return {
        id: entry.id, groupId: entry.group, group: t(GROUPS.find((g) => g.id === entry.group)!.title),
        name: t(entry.name), how: t(entry.how), when: entry.when ? t(entry.when) : '',
        found: buildable ? hand.built.has(entry.id) : present, present, buildable,
      };
    });
  }
  const api = {
    game, tool, settings, growth,
    dismissWelcome,
    get busy() { return searching || growth.active; },
    get searching() { return searching; },
    get townName() { return shelf.name; },
    get currentTownId() { return shelf.current; },
    setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
      if (!validSetting(key, value)) return false;
      settings[key] = value;
      try { storage.setItem(PREFS, JSON.stringify(settings)); }
      catch { notice('设置已在本次游戏生效，本机暂时无法记住。'); }
      changed();
      return true;
    },
    beginStroke(pick: PickedFace) {
      if (growth.active || searching || tool.item === 'idle' || !isLandTool(tool.item)) return false;
      endStroke();
      game.begin();
      stroke = true;
      levelHeight = game.terrain.height[columnIndex(keyX(pick.cell), keyZ(pick.cell))];
      return true;
    },
    endStroke,
    applyPick(pick: PickedFace | null, rayDir?: Vec3, erase = false): boolean {
      dismissWelcome();
      if (searching || !pick || tool.item === 'idle') return false;
      if (growth.active) { growth.skip(); return false; }
      if (!erase && isMischiefTool(tool.item)) return false;
      const active: ToolState = { ...tool, item: tool.item, ...(levelHeight === undefined ? {} : { levelTo: levelHeight }) };
      const ctx = { world: game.world, terrain: game.terrain, kinds: game.shape.kinds, rayDir };
      const run = growthOf(active.item);
      if (!erase && (run === 'up' || run === 'ground') && tool.length > 1) {
        const plan = planRun(active, pick, ctx, tool.length);
        if (plan.refusal) notice(say(plan.refusal));
        return handChanged(hand.hand(() => game.editRun(plan.edits)) > 0);
      }
      const plan = erase ? planErase(pick, ctx) : planUse(active, pick, ctx);
      return handChanged(hand.hand(() => {
        if (plan.steps && plan.steps.length > 1) return game.editRun(plan.steps) > 0;
        let reason = plan.refusal ?? '';
        for (const edit of plan.tries) {
          const result = game.edit(edit);
          if (result.ok) return true;
          reason ||= result.reason;
        }
        if (reason && !(stroke && active.item === 'level')) notice(say(reason));
        return false;
      }));
    },
    undo() { if (searching) return false; endStroke(); growth.stop(); return handChanged(game.undo()); },
    redo() { if (searching || growth.active) return false; endStroke(); return handChanged(game.redo()); },
    tick(now: number, townPresented = true) {
      if (welcome && townPresented) {
        firstFrame ??= now;
        if (now - firstFrame >= 900) {
          dismissWelcome();
          if (!api.busy && !worthKeeping()) {
            notice('小镇正在自己长出来，轻点岛面即可快进。');
            void api.grow().catch(() => notice('可以从建造栏开始你的小镇。'));
          }
        }
      }
      const before = game.world;
      growth.tick(now);
      if (before !== game.world) { lastGrowthEdit = now; growthDressing = true; }
    },
    skipGrowth() { growth.skip(); },
    poll(now = performance.now()) {
      // The previous dressing stays on screen while the new town is resolved.
      // Give the edit its own frame, then work through the same ordered rules.
      if (handDressing === 'firstFrame') {
        handDressing = 'resolving';
        return null;
      }
      const sliced = isTapTap && (growth.active || growthDressing || handDressing === 'resolving');
      if (sliced && (lastGrowthEdit === now || performance.now() - now >= 6)) return null;
      if (!dressDue(now, lastDressed, growth.active)) return null;
      const deadline = sliced ? performance.now() + 5 : 0;
      const previouslyResolved = resolvedHandTown;
      const ready = previouslyResolved ?? game.poll(sliced ? () => performance.now() >= deadline : undefined);
      if (ready) {
        // Publishing updates the live layout and residents together. Give it a fresh
        // frame if the last rules already spent a substantial part of this one.
        if (handDressing && !previouslyResolved && performance.now() - now >= 3) {
          resolvedHandTown = ready;
          return null;
        }
        resolvedHandTown = null;
        handDressing = undefined;
        growthDressing = false;
        lastDressed = now;
        dressing = ready.dressing;
        oldGuide = null;
        hand.dressed(ready.shape, ready.dressing);
        return { ...ready, sliced };
      }
      return null;
    },
    guide() { return oldGuide ??= guideRows(); },
    flush,
    exportCode() { return encodeTown(game.world); },
    importCode(text: string): string | null {
      if (searching) return '正在准备新岛，请稍后再导入。';
      // The website uses #t= in its share links. Saved files use a JSON wrapper.
      const raw = String(text || '').trim();
      const index = raw.indexOf('#t=');
      const result = readTownFile(index === -1 ? raw : raw.slice(index + 3));
      if (!result.ok) return say(result.reason);
      if (!canLeave()) return '当前小镇尚未保存。';
      shelf.detach();
      shelf.suggestName('导入的小镇');
      restart(resume(result.world));
      return flush() ? null : '小镇已打开，本机暂时无法保存。';
    },
    async towns() { flush(); return shelf.list(); },
    openTown(id: string): string | null {
      if (searching || !canLeave()) return '暂时无法切换小镇。';
      const world = shelf.open(id);
      if (!world) return '这个小镇暂时无法打开。';
      restart(resume(world));
      return null;
    },
    renameTown(id: string, name: string) { flush(); const ok = shelf.rename(id, name); changed(); return ok; },
    deleteTown(id: string) { const ok = shelf.remove(id); changed(); return ok; },
    newIsland(kindOrSeed: string | number = 'random') {
      return runPlan(async () => {
        if (typeof kindOrSeed === 'number') {
          if (!fresh(kindOrSeed | 0)) return false;
        }
        else if (ISLAND_KINDS.includes(kindOrSeed as IslandKind)) {
          const found = await search(findIsland(kindOrSeed as IslandKind, seed()));
          if (!fresh(found.seed, found.island.terrain)) return false;
        } else if (!fresh(seed())) return false;
        return flush();
      });
    },
    grow(spec = 'here:random') {
      return runPlan(async () => {
        const [scope, value] = spec.split(':');
        const kind = CHARACTERS.includes(value as Character) ? value as Character : null;
        const regrow = growth.active;
        if (!canLeave()) return false;
        let plan: GrownTown | null = null;
        if (scope === 'new') {
          if (kind) {
            const found = await search(findIslandForTown(kind, seed()));
            if (!fresh(found.seed, found.island.terrain)) return false;
            plan = found.plan;
          } else if (!fresh(seed())) return false;
        }
        plan ??= kind ? planKind(game.terrain, game.world.seed, kind) : planTown(game.terrain, game.world.seed, { avoid: shown });
        if (!plan) { notice('这座岛的地形不适合这种小镇，可以选“在新岛生成”。'); return false; }
        if (!regrow && game.world !== grownWorld && worthKeeping()) shelf.detach();
        shown = shown.includes(plan.character) ? [plan.character] : [...shown, plan.character];
        shelf.suggestName(grownNames[plan.character]);
        growth.start(plan.edits);
        changed();
        return true;
      });
    },
  };
  return api;
}

export type Model = ReturnType<typeof createModel>;
