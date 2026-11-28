import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('keeps the previous mini-tool town and saves new progress through native storage', async () => {
  vi.stubEnv('VITE_XHS', '1');
  const stateKey = 'little-city.state.v1';
  const townKey = 'little-city.town.v1';
  const records = new Map([[stateKey, JSON.stringify({ [townKey]: 'existing town code' })]]);
  const webStorage = vi.fn(() => { throw new Error('Web Storage is unavailable in the mini-tool'); });
  const reportFailure = vi.fn();
  const setStorage = vi.fn(async ({ key, data }: { key: string; data: string }) => {
    records.set(key, data);
    return { errMsg: 'setStorage:ok' };
  });
  vi.stubGlobal('window', {
    get localStorage() { return webStorage(); },
    xhs: {
      launchOptions: { miniToolEnv: { buildVersion: 9530000 } },
      miniTool: {
        getStorageInfo: async () => ({ errMsg: 'getStorageInfo:ok', keys: [...records.keys()] }),
        getStorage: async ({ key }: { key: string }) => ({ errMsg: 'getStorage:ok', data: records.get(key) }),
        setStorage,
        removeStorage: async () => ({ errMsg: 'removeStorage:ok' }),
      },
    },
  });

  const { flushStorage, initStorage, storage } = await import('./storage');
  await initStorage(reportFailure);
  const active = storage();
  expect(active?.getItem(townKey)).toBe('existing town code');
  const progress = { 'lc:almanac.built': '["chapel"]', 'lc:dots': '{}', 'lc:tutorial': 'done' };
  for (const [key, value] of Object.entries(progress)) active?.setItem(key, value);
  expect(await flushStorage()).toBe(true);
  expect(setStorage).toHaveBeenCalledOnce();
  expect(JSON.parse(records.get(stateKey)!)).toEqual({ [townKey]: 'existing town code', ...progress });

  vi.resetModules();
  const reopened = await import('./storage');
  await reopened.initStorage(reportFailure);
  expect(reopened.storage()?.getItem(townKey)).toBe('existing town code');
  expect(reopened.storage()?.getItem('lc:almanac.built')).toBe(progress['lc:almanac.built']);
  expect(webStorage).not.toHaveBeenCalled();
  expect(reportFailure).not.toHaveBeenCalled();
});
