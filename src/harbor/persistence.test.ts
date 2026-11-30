import { afterEach, expect, it, vi } from 'vitest';
import { applyAction, newGame, type HarborState } from './economy';
import { openHarborSave } from './persistence';

const key = 'harbor-town.v1.run';
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('resumes interrupted trips and closed receipts, preserves damaged saves, and detects another window saving', async () => {
  const rows = new Map<string, string>([['little-city.state.v1','upstream']]);
  const web = { getItem: (k: string) => rows.get(k) ?? null, setItem: (k: string, v: string) => rows.set(k,v) };
  vi.stubGlobal('window', { localStorage: web });
  const a = await openHarborSave();
  const b = await openHarborSave();
  let s = newGame();
  for (const action of [
    { type:'reserve', good:'bread', delta:2 }, { type:'ship' }, { type:'sell', good:'bread', quantity:1 },
    { type:'close' }, { type:'build', upgrade:'bridge' }, { type:'next' }, { type:'receive' },
    { type:'close' }, { type:'next' }, { type:'close' }, { type:'next' }, { type:'close' },
  ] as const) {
    s = applyAction(s, action);
    expect(await a.save(s)).toBe(true);
    expect((await openHarborSave()).state).toEqual(s);
  }
  expect(await b.save(newGame(6))).toBe(false);
  expect(b.writable).toBe(false);
  const broken: HarborState = { ...s, cash: 9000 };
  rows.set(key, JSON.stringify(broken));
  const guarded = await openHarborSave();
  expect(guarded.writable).toBe(false);
  expect(await guarded.save(newGame())).toBe(false);
  expect(rows.get(key)).toBe(JSON.stringify(broken));
  expect(rows.get('little-city.state.v1')).toBe('upstream');
});

function native(rows: Map<string, string>, write: (key: string, data: string) => Promise<{errMsg: string}>) {
  const bridge = {
    getStorageInfo: async () => ({ errMsg:'getStorageInfo:ok', keys:[...rows.keys()] }),
    getStorage: async ({key}: {key:string}) => ({errMsg:'getStorage:ok', data:rows.get(key)}),
    setStorage: ({key,data}: {key:string;data:string}) => write(key,data),
  };
  vi.stubGlobal('window', { xhs: { launchOptions:{ miniToolEnv:{ buildVersion:'9550000' } }, miniTool:bridge },
    get localStorage() { throw new Error('Mini tool must use native storage'); } });
  return bridge;
}

it('coalesces native writes while an earlier acknowledgement is outstanding, and retries a committed write after its acknowledgement is lost', async () => {
  const rows = new Map<string, string>();
  let resume!: () => void;
  let first = true;
  const blocked = new Promise<void>((resolve) => { resume = resolve; });
  native(rows, async (k, data) => {
    rows.set(k,data);
    if (first) {
      first = false;
      await blocked;
      throw new Error('acknowledgement lost');
    }
    return {errMsg:'setStorage:ok'};
  });
  const storage = await openHarborSave();
  const a = newGame();
  const b = applyAction(a, {type:'sell',good:'bread',quantity:1});
  const firstSave = storage.save(a);
  const secondSave = storage.save(b);
  resume();
  expect(await firstSave).toBe(false);
  expect(await secondSave).toBe(false);
  expect(await storage.save(b)).toBe(true);
  expect((await openHarborSave()).state).toEqual(b);
  rows.delete(key);
  expect(await storage.save(a)).toBe(false);
  expect(rows.has(key)).toBe(false);
});

it('never attaches storage after a timed-out startup read or overwrites an unknown version', async () => {
  vi.useFakeTimers();
  const rows = new Map([[key, '{"version":9}']]);
  const write = vi.fn(async () => ({errMsg:'setStorage:ok'}));
  const bridge = native(rows, write);
  expect((await openHarborSave()).writable).toBe(false);
  const delayed = new Promise<{errMsg:string;keys:string[]}>((resolve) => { setTimeout(() => resolve({errMsg:'getStorageInfo:ok',keys:[key]}), 4100); });
  bridge.getStorageInfo = () => delayed;
  const opening = openHarborSave();
  await vi.advanceTimersByTimeAsync(4000);
  const detached = await opening;
  expect(detached.writable).toBe(false);
  await vi.advanceTimersByTimeAsync(200);
  expect(await detached.save(newGame())).toBe(false);
  expect(write).not.toHaveBeenCalled();
});
