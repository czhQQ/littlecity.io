// Mirror the active town and preferences for the synchronous game model. A single
// native JSON write commits town, id and previous-town recovery state together.
import type { TownEntry, TownLibrary } from './library';
import { getClientVersion, getMiniTool, isMiniTool } from './xhs';

export type CityStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

type NativeResult = { errMsg: string };
type NativeStorage = {
  getStorageInfo(): Promise<NativeResult & { keys?: string[] }>;
  getStorage(options: { key: string }): Promise<NativeResult & { data?: string | null }>;
  setStorage(options: { key: string; data: string }): Promise<NativeResult>;
  removeStorage(options: { key: string }): Promise<NativeResult>;
};

const STATE_KEY = 'little-city.state.v1';
const TOWN_PREFIX = 'little-city.library.v1.';
const STORAGE_MIN_VERSION = 9460;
const STORAGE_STARTUP_TIMEOUT_MS = 4000;

let activeStorage: CityStorage | null = null;
let activeTownLibrary: TownLibrary | null = null;
let waitForWrite: () => Promise<boolean> = async () => false;

export function storage(): CityStorage | null {
  if (isMiniTool) return activeStorage;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Wait for the platform to acknowledge queued writes, retrying any failed snapshot. */
export const flushStorage = (): Promise<boolean> => isMiniTool ? waitForWrite() : Promise.resolve(true);

export function nativeTownLibrary(): TownLibrary | null {
  return activeTownLibrary;
}

function confirm(result: NativeResult, method: string): void {
  if (result?.errMsg !== method + ':ok') throw new Error('小红书未确认存储操作');
}

async function readData(api: NativeStorage, key: string): Promise<unknown> {
  const result = await api.getStorage({ key });
  confirm(result, 'getStorage');
  if (typeof result.data !== 'string' || result.data === '') throw new Error('存档目录中的记录无法读取');
  return JSON.parse(result.data);
}

function decodeState(raw: unknown): Record<string, string> {
  const decoded: Record<string, string> = Object.create(null);
  if (raw === null) return decoded;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('小镇存档格式无效');
  for (const key of Object.keys(raw)) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value !== 'string') throw new Error('小镇存档格式无效');
    decoded[key] = value;
  }
  return decoded;
}

async function readInitialStorage(expired: () => boolean) {
  const version = await getClientVersion();
  if (expired()) return null;
  const bridge = getMiniTool();
  if (version === null || version < STORAGE_MIN_VERSION || !bridge
    || !['getStorageInfo', 'getStorage', 'setStorage', 'removeStorage'].every((method) => typeof bridge[method] === 'function')) return null;
  const api = bridge as unknown as NativeStorage;
  const info = await api.getStorageInfo();
  if (expired()) return null;
  confirm(info, 'getStorageInfo');
  if (!Array.isArray(info.keys) || !info.keys.every((key) => typeof key === 'string')) throw new Error('未能读取存档目录');
  const keys = new Set(info.keys);
  const rawState = keys.has(STATE_KEY) ? await readData(api, STATE_KEY) : undefined;
  if (expired()) return null;
  if (rawState === null) throw new Error('存档目录中的小镇无法读取');
  return { api, keys, data: decodeState(rawState ?? null) };
}

export async function initStorage(onFailure: () => void): Promise<void> {
  if (!isMiniTool) return;
  const expiresAt = Date.now() + STORAGE_STARTUP_TIMEOUT_MS;
  const expired = (): boolean => Date.now() >= expiresAt;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), STORAGE_STARTUP_TIMEOUT_MS);
    });
    // A late response must never attach storage to a town that already started without it.
    const initial = await Promise.race([readInitialStorage(expired), deadline]);
    if (!initial || expired()) {
      onFailure();
      return;
    }
    const { api, keys, data } = initial;

    const write = async (key: string, value: unknown): Promise<void> => {
      confirm(await api.setStorage({ key, data: JSON.stringify(value) }), 'setStorage');
      keys.add(key);
    };

    // Commit synchronously related edits together. While a write is pending,
    // replace the pending snapshot with the newest state instead of queuing old ones.
    let changed = false;
    let ready: Promise<boolean> | null = null;
    const flush = (): Promise<boolean> => {
      if (ready) return ready;
      if (!changed) return Promise.resolve(true);
      ready = Promise.resolve().then(async () => {
        try {
          while (changed) {
            changed = false;
            await write(STATE_KEY, data);
          }
          return true;
        } catch {
          // Keep the latest snapshot pending for the next save or explicit flush.
          changed = true;
          onFailure();
          return false;
        } finally {
          ready = null;
        }
      });
      return ready;
    };
    const schedule = (): void => {
      changed = true;
      void flush();
    };
    waitForWrite = flush;
    activeStorage = {
      getItem(key) {
        return data[key] ?? null;
      },
      setItem(key, value) {
        if (!changed && data[key] === value) return;
        data[key] = value;
        schedule();
      },
      removeItem(key) {
        delete data[key];
        schedule();
      },
    };

    // Keep individual towns below the per-key limit collectively by storing
    // each record independently. A corrupt or unreadable record stays protected.
    const unreadable = new Set<string>();
    activeTownLibrary = {
      async all() {
        const rows: TownEntry[] = [];
        for (const key of keys) {
          if (!key.startsWith(TOWN_PREFIX)) continue;
          try {
            const entry = await readData(api, key) as TownEntry | null;
            if (entry === null || typeof entry.id !== 'string' || key !== TOWN_PREFIX + entry.id
              || typeof entry.name !== 'string' || typeof entry.code !== 'string') throw new Error('小镇记录无法读取');
            rows.push(entry);
          } catch {
            unreadable.add(key);
            onFailure();
          }
        }
        return rows;
      },
      async put(entry) {
        const key = TOWN_PREFIX + entry.id;
        if (unreadable.has(key)) throw new Error('保留无法读取的小镇记录');
        await write(key, entry);
      },
      async remove(id) {
        const key = TOWN_PREFIX + id;
        if (!keys.has(key)) return;
        if (unreadable.has(key)) throw new Error('保留无法读取的小镇记录');
        confirm(await api.removeStorage({ key }), 'removeStorage');
        keys.delete(key);
      },
    };
  } catch {
    // When a load fails, this session can still play. It cannot overwrite the unseen data.
    onFailure();
  } finally {
    clearTimeout(timer);
  }
}
