import type { World } from '@/core/world';
import { decodeTown, encodeTown } from '@/world/save';
import { savePrefix } from './target';

export interface StorageApi {
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: string): void;
  removeStorageSync(key: string): void;
  getStorageInfoSync(): { keys: string[] };
}

interface TownRow {
  id: string;
  name: string;
  code: string;
  updated: number;
  named: boolean;
}

const ACTIVE = savePrefix + 'active.v1';
const ROW = savePrefix + 'town.v1.';

/** Each town has its own WeChat storage entry. Switching towns commits its new
 * entry before changing the active pointer, so a failed switch leaves both copies. */
export function createTownShelf(wx: StorageApi, notice: (message: string) => void) {
  const rows = new Map<string, TownRow>();
  let current: TownRow | null = null;
  let initial: World | null = null;
  let preferredName = '';
  let serial = 1;
  let writable = true;
  let previousPointer = '';

  const stringAt = (key: string): string => {
    const value = wx.getStorageSync(key);
    if (value == null || value === '') return '';
    if (typeof value !== 'string') throw new Error('存档格式无法读取');
    return value;
  };
  try {
    const keys = wx.getStorageInfoSync().keys;
    for (const key of keys) {
      if (!key.startsWith(ROW)) continue;
      // Retain unknown rows on disk. A damaged row should not hide a neighbour.
      try {
        const row = JSON.parse(stringAt(key)) as TownRow;
        if (key !== ROW + row.id || typeof row.name !== 'string' || typeof row.code !== 'string') continue;
        rows.set(row.id, row);
        const match = /^小镇 (\d+)$/.exec(row.name);
        if (match) serial = Math.max(serial, Number(match[1]) + 1);
      } catch { /* Other towns remain accessible. */ }
    }
    previousPointer = stringAt(ACTIVE);
    if (previousPointer) {
      const p = JSON.parse(previousPointer);
      const row = typeof p.id === 'string' ? rows.get(p.id) : null;
      const code = row?.code ?? p.code;
      if (typeof code !== 'string') throw new Error('无法读取上次的小镇');
      const result = decodeTown(code);
      if (!result.ok) throw new Error('上次的小镇需要较新的游戏版本');
      initial = result.world;
      current = row ?? null;
    }
  } catch {
    writable = false;
    notice('本机存档暂时无法读取，本次进度可用小镇代码带走。');
  }

  const put = (row: TownRow) => {
    if (!writable) throw new Error('本机存档暂时无法写入');
    wx.setStorageSync(ROW + row.id, JSON.stringify(row));
    rows.set(row.id, row);
  };
  const point = (pointer: { id: string } | { code: string }) => {
    const text = JSON.stringify(pointer);
    if (text !== previousPointer) wx.setStorageSync(ACTIVE, text);
    previousPointer = text;
  };
  return {
    initial,
    get current() { return current?.id ?? null; },
    get name() { return current?.name || preferredName || '我的小镇'; },
    detach() { current = null; preferredName = ''; },
    suggestName(name: string) { preferredName = name; },
    save(world: World, worth: () => boolean): boolean {
      if (!writable) return false;
      try {
        const code = encodeTown(world);
        if (!current && !worth()) { point({ code }); return true; }
        const date = Date.now();
        const name = (current?.named ? current.name : preferredName || current?.name) || '小镇 ' + serial++;
        const row: TownRow = {
          id: current?.id ?? (date.toString(36) + '-' + Math.random().toString(36).slice(2, 12)),
          name, code, updated: date, named: current?.named ?? false,
        };
        put(row);
        current = row;
        point({ id: row.id });
        return true;
      } catch { return false; }
    },
    list() {
      return [...rows.values()].sort((a, b) => b.updated - a.updated)
        .map(({ id, name, updated }) => ({ id, name, updated, current: id === current?.id }));
    },
    open(id: string): World | null {
      const row = rows.get(id);
      if (!row) return null;
      const decoded = decodeTown(row.code);
      if (!decoded.ok) return null;
      try { if (!writable) return null; point({ id }); }
      catch { return null; }
      current = row;
      preferredName = '';
      return decoded.world;
    },
    rename(id: string, text: string) {
      const row = rows.get(id);
      const name = text.trim().slice(0, 60);
      if (!row || !name) return false;
      try {
        const next = { ...row, name, named: true };
        put(next);
        if (current?.id === id) current = next;
        return true;
      } catch { return false; }
    },
    remove(id: string) {
      if (!writable || !rows.has(id) || current?.id === id) return false;
      try {
        wx.removeStorageSync(ROW + id);
        rows.delete(id);
        return true;
      } catch { return false; }
    },
  };
}
