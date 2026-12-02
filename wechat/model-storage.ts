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

type TownSummary = Omit<TownRow, 'code'>;
const ACTIVE = savePrefix + 'active.v1';
const ROW = savePrefix + 'town.v1.';

/** Each town has its own WeChat storage entry. Switching towns commits its new
 * entry before changing the active pointer, so a failed switch leaves both copies. */
export function createTownShelf(wx: StorageApi, notice: (message: string) => void) {
  const rows = new Map<string, TownSummary>();
  let current: TownSummary | null = null;
  let initial: World | null = null;
  let preferredName = '';
  let serial = 1;
  let writable = true;
  let previousPointer = '';
  let listed = false;

  const stringAt = (key: string): string => {
    const value = wx.getStorageSync(key);
    if (value == null || value === '') return '';
    if (typeof value !== 'string') throw new Error('存档格式无法读取');
    return value;
  };
  const readRow = (id: string): TownRow | null => {
    try {
      const text = stringAt(ROW + id);
      if (!text) return null;
      const row = JSON.parse(text) as TownRow;
      return row?.id === id && typeof row.name === 'string' && typeof row.code === 'string' ? row : null;
    } catch { return null; }
  };
  const remember = ({ id, name, updated, named }: TownRow): TownSummary => {
    const summary = { id, name, updated, named };
    rows.set(id, summary);
    const match = /^小镇 (\d+)$/.exec(name);
    if (match) serial = Math.max(serial, Number(match[1]) + 1);
    return summary;
  };
  const loadList = () => {
    if (listed) return;
    for (const key of wx.getStorageInfoSync().keys) {
      if (!key.startsWith(ROW)) continue;
      const id = key.slice(ROW.length);
      if (rows.has(id)) continue;
      const row = readRow(id);
      if (row) remember(row);
    }
    listed = true;
  };
  try {
    // Restoring one town needs only the active pointer and its row, regardless of shelf size.
    previousPointer = stringAt(ACTIVE);
    if (previousPointer) {
      const p = JSON.parse(previousPointer);
      const row = typeof p.id === 'string' ? readRow(p.id) : null;
      const code = row?.code ?? p.code;
      if (typeof code !== 'string') throw new Error('无法读取上次的小镇');
      const result = decodeTown(code);
      if (!result.ok) throw new Error('上次的小镇需要较新的游戏版本');
      initial = result.world;
      current = row ? remember(row) : null;
    }
  } catch {
    writable = false;
    notice('本机存档暂时无法读取，本次进度可用小镇代码带走。');
  }

  const put = (row: TownRow) => {
    if (!writable) throw new Error('本机存档暂时无法写入');
    wx.setStorageSync(ROW + row.id, JSON.stringify(row));
    return remember(row);
  };
  const point = (pointer: { id: string } | { code: string }) => {
    const text = JSON.stringify(pointer);
    if (text !== previousPointer) wx.setStorageSync(ACTIVE, text);
    previousPointer = text;
  };
  return {
    takeInitial() {
      const restored = initial;
      initial = null;
      return restored;
    },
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
        let name = current?.named ? current.name : preferredName || current?.name;
        if (!name) { loadList(); name = '小镇 ' + serial++; }
        const row: TownRow = {
          id: current?.id ?? (date.toString(36) + '-' + Math.random().toString(36).slice(2, 12)),
          name, code, updated: date, named: current?.named ?? false,
        };
        current = put(row);
        point({ id: row.id });
        return true;
      } catch { return false; }
    },
    list() {
      try { loadList(); }
      catch { notice('本机暂时无法列出全部小镇。'); }
      return [...rows.values()].sort((a, b) => b.updated - a.updated)
        .map(({ id, name, updated }) => ({ id, name, updated, current: id === current?.id }));
    },
    open(id: string): World | null {
      const row = readRow(id);
      if (!row) return null;
      const decoded = decodeTown(row.code);
      if (!decoded.ok) return null;
      try { if (!writable) return null; point({ id }); }
      catch { return null; }
      current = remember(row);
      preferredName = '';
      return decoded.world;
    },
    rename(id: string, text: string) {
      const row = readRow(id);
      const name = text.trim().slice(0, 60);
      if (!row || !name) return false;
      try {
        const next = { ...row, name, named: true };
        const summary = put(next);
        if (current?.id === id) current = summary;
        return true;
      } catch { return false; }
    },
    remove(id: string) {
      if (!writable || current?.id === id || (!rows.has(id) && !readRow(id))) return false;
      try {
        wx.removeStorageSync(ROW + id);
        rows.delete(id);
        return true;
      } catch { return false; }
    },
  };
}
