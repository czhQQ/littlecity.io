import { expect, test, vi } from 'vitest';
import { createTownShelf } from '../wechat/model-storage';
import { savePrefix } from '../wechat/target';
import { links } from '../src/world/old-links.json';

const active = savePrefix + 'active.v1';
const key = (id: string) => savePrefix + 'town.v1.' + id;
const fixture = links.find((link) => link.name === 'grown, generator 1, seed 4')!;

function storage() {
  const records = new Map<string, string>();
  const api = {
    getStorageSync: vi.fn((k: string) => records.get(k) ?? ''),
    getStorageInfoSync: vi.fn(() => ({ keys: [...records.keys()] })),
    setStorageSync(k: string, v: string) { records.set(k, v); },
    removeStorageSync(k: string) { records.delete(k); },
  };
  for (let i = 1; i <= 40; i++) {
    const id = String(i);
    records.set(key(id), JSON.stringify({ id, name: '小镇 ' + i, updated: i, named: false, code: fixture.code }));
  }
  return { records, api };
}

test('restoring a shelf reads just the active town, then lists and edits its neighbours on demand', () => {
  const { api, records } = storage();
  records.set(active, JSON.stringify({ id: '7' }));
  records.set(key('damaged'), '{');
  const notice = vi.fn();
  const shelf = createTownShelf(api, notice);
  expect(api.getStorageSync.mock.calls.flat()).toEqual([active, key('7')]);
  expect(api.getStorageInfoSync).not.toHaveBeenCalled();
  expect(shelf.takeInitial()?.blocks.size).toBe(fixture.blocks);
  expect(shelf.takeInitial()).toBeNull();
  expect(shelf.name).toBe('小镇 7');
  expect(shelf.rename('2', '老海港')).toBe(true);
  expect(shelf.list()).toHaveLength(40);
  expect(shelf.open('2')?.blocks.size).toBe(fixture.blocks);
  expect(shelf.name).toBe('老海港');
  expect(JSON.parse(records.get(active)!)).toEqual({ id: '2' });
  expect(shelf.remove('2')).toBe(false);
  expect(shelf.remove('1')).toBe(true);
  expect(records.get(key('damaged'))).toBe('{');
  expect(notice).not.toHaveBeenCalled();
});

test('an inline legacy pointer can still become a named town after a cold start', () => {
  const { api, records } = storage();
  records.set(active, JSON.stringify({ code: fixture.code }));
  const shelf = createTownShelf(api, vi.fn());
  const town = shelf.takeInitial()!;
  expect(api.getStorageSync.mock.calls.flat()).toEqual([active]);
  expect(shelf.save(town, () => true)).toBe(true);
  expect(shelf.name).toBe('小镇 41');
  expect(shelf.list()).toHaveLength(41);
  expect(createTownShelf(api, vi.fn()).takeInitial()?.blocks.size).toBe(fixture.blocks);
});

test('an unreadable active pointer cannot overwrite a previous save', () => {
  const { api, records } = storage();
  const original = JSON.stringify({ id: 'missing' });
  records.set(active, original);
  const notice = vi.fn();
  const shelf = createTownShelf(api, notice);
  expect(shelf.takeInitial()).toBeNull();
  expect(shelf.open('7')).toBeNull();
  expect(shelf.rename('7', '旧档')).toBe(false);
  expect(records.get(active)).toBe(original);
  expect(notice).toHaveBeenCalledOnce();
});
