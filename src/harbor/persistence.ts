import { getClientVersion, getMiniTool, isMiniTool } from '@/app/xhs';
import { BUILD_COST, PRICE, ordersFor, retailCapacity, supplyFor, type HarborState, type Stock } from './economy';

const KEY = 'harbor-town.v1.run';
const TIMEOUT = 4000;
export interface HarborSave {
  readonly state: HarborState | null;
  readonly writable: boolean;
  save(state: HarborState): Promise<boolean>;
}
type NativeReply = { errMsg?: string; data?: string; keys?: string[] };
type Native = {
  getStorageInfo(): Promise<NativeReply>;
  getStorage(options: { key: string }): Promise<NativeReply>;
  setStorage(options: { key: string; data: string }): Promise<NativeReply>;
};
const disabled: HarborSave = { state: null, writable: false, save: async () => false };
const record = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const amount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const stock = (x: unknown): x is Stock => record(x) && amount(x.bread) && amount(x.apple);
const sameStock = (a: Stock, b: Stock): boolean => a.bread === b.bread && a.apple === b.apple;

/** Validate receipts against every shipment, build and shelf sale before enabling writes to an existing save. */
function decoded(raw: string | null): HarborState | null {
  if (raw === null) return null;
  const data: unknown = JSON.parse(raw);
  if (!record(data) || data.version !== 1 || !amount(data.voyage) || data.voyage < 1 || data.voyage > 4
    || !['trading', 'between', 'finished'].includes(String(data.phase)) || ![0, 2, 6].includes(Number(data.thirdApples))
    || typeof data.thirdApples !== 'number' || !amount(data.cash) || !amount(data.inTransit)
    || !stock(data.stock) || !stock(data.retail) || !stock(data.reserved) || !stock(data.held)
    || !Array.isArray(data.history) || !record(data.best)
    || !Object.entries(data.best).every(([k, n]) => ['0','2','6'].includes(k) && amount(n))) throw new Error('存档格式无法识别');
  const s = data as unknown as HarborState;
  const closed = s.phase !== 'trading';
  if (s.history.length !== s.voyage - (closed ? 0 : 1) || (s.phase === 'finished') !== (closed && s.voyage === 4)
    || (closed && (s.inTransit !== 0 || s.selected !== null)) || (s.shipped && s.selected)
    || (s.phase === 'finished' && (s.best[s.thirdApples] ?? -1) < s.cash)) throw new Error('航次记录不一致');
  for (const kind of ['bridge', 'stall'] as const) {
    const from = kind === 'bridge' ? s.bridgeFrom : s.stallFrom;
    if (s[kind] !== (from !== null) || (from !== null && (!amount(from) || from < 2 || from > 4 || from > s.voyage + (closed ? 1 : 0)))) throw new Error('建设记录不一致');
  }
  const selected = ordersFor(s.voyage).find((o) => o.id === s.selected);
  if (s.selected !== null && !selected) throw new Error('预留的船单无法识别');
  for (const kind of ['bread', 'apple'] as const) {
    if (s.held[kind] + s.reserved[kind] > s.stock[kind] || s.reserved[kind] > (selected?.[kind] ?? 0) || (s.voyage === 4 && s.held[kind] !== 0)) throw new Error('预留数量不一致');
  }

  let coins = 0;
  const goods = { bread: 0, apple: 0 };
  for (let v = 1; v <= s.voyage; v++) {
    if (s.bridgeFrom === v) coins -= BUILD_COST.bridge;
    if (s.stallFrom === v) coins -= BUILD_COST.stall;
    if (coins < 0) throw new Error('建设记录超支');
    const prior = v <= s.history.length;
    const receipt = prior ? s.history[v - 1] : undefined;
    if (prior && (!record(receipt) || receipt.voyage !== v || !stock(receipt.retail) || !stock(receipt.stock))) throw new Error('航次账目缺失');
    const id = receipt ? receipt.order : s.shipped;
    const order = ordersFor(v).find((o) => o.id === id);
    if (id !== null && !order) throw new Error('已交船单无法识别');
    const shelf = receipt ? receipt.retail : s.retail;
    const inTransit = receipt ? receipt.missedBread : s.inTransit;
    const supply = supplyFor(s, v);
    if ((inTransit !== 0 && !(inTransit === 2 && supply.bread === 4)) || shelf.bread + shelf.apple > retailCapacity(s, v)) throw new Error('本航供需不一致');
    goods.bread += supply.bread - inTransit - (order?.bread ?? 0) - shelf.bread;
    goods.apple += supply.apple - (order?.apple ?? 0) - shelf.apple;
    const shelfIncome = shelf.bread * PRICE.bread + shelf.apple * PRICE.apple;
    coins += (order?.pay ?? 0) + shelfIncome;
    if (!amount(goods.bread) || !amount(goods.apple) || (receipt && (receipt.cash !== coins || receipt.retailIncome !== shelfIncome
      || receipt.shipIncome !== (order?.pay ?? 0) || !sameStock(receipt.stock, goods)))) throw new Error('收支与库存不符');
    if (receipt && v === s.voyage && (s.shipped !== id || !sameStock(s.retail, shelf))) throw new Error('本航回执不一致');
  }
  if (s.bridgeFrom === s.voyage + 1) coins -= BUILD_COST.bridge;
  if (s.stallFrom === s.voyage + 1) coins -= BUILD_COST.stall;
  if (coins !== s.cash || !sameStock(goods, s.stock)) throw new Error('现金或库存不符');
  return s;
}

async function deadline<T>(operation: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), TIMEOUT); })]);
  } finally {
    clearTimeout(timer);
  }
}

function openWeb(): HarborSave {
  const store = window.localStorage;
  let previous = store.getItem(KEY);
  const state = decoded(previous);
  let writable = true;
  return {
    state,
    get writable() { return writable; },
    async save(s) {
      if (!writable) return false;
      try {
        if (store.getItem(KEY) !== previous) {
          writable = false;
          return false;
        }
        const next = JSON.stringify(s);
        if (next !== previous) store.setItem(KEY, next);
        previous = next;
        return true;
      } catch { return false; }
    },
  };
}

async function openNative(): Promise<HarborSave> {
  const version = await getClientVersion();
  const bridge = getMiniTool();
  if (!version || version < 9460 || !bridge || !['getStorageInfo','getStorage','setStorage'].every((k) => typeof bridge[k] === 'function')) return disabled;
  const api = bridge as unknown as Native;
  const read = async (): Promise<string | null> => {
    const info = await api.getStorageInfo();
    if (info?.errMsg !== 'getStorageInfo:ok' || !Array.isArray(info.keys) || !info.keys.every((k) => typeof k === 'string')) throw new Error('无法确认已有存档');
    if (!info.keys.includes(KEY)) return null;
    const value = await api.getStorage({ key: KEY });
    if (value?.errMsg !== 'getStorage:ok' || typeof value.data !== 'string') throw new Error('已有存档无法读取');
    return value.data;
  };
  let previous = await read();
  const state = decoded(previous);
  let writable = true;
  let pending: string | null = null;
  let attempted: string | null = null;
  let running: Promise<boolean> | undefined;
  const drain = async (): Promise<boolean> => {
    try {
      while (pending !== null) {
        const next: string = pending;
        pending = null;
        const current = await read();
        // An acknowledgement can be lost after the service committed our own write.
        if (current !== previous && (attempted === null || current !== attempted)) {
          writable = false;
          return false;
        }
        if (current !== next) {
          attempted = next;
          const result = await api.setStorage({ key: KEY, data: next });
          if (result?.errMsg !== 'setStorage:ok') return false;
        }
        previous = next;
        attempted = null;
      }
      return true;
    } catch { return false; }
    finally { running = undefined; }
  };
  return {
    state,
    get writable() { return writable; },
    save(s) {
      if (!writable) return Promise.resolve(false);
      pending = JSON.stringify(s);
      running ??= drain();
      // A stalled native call may still commit later. Never start a second writer while it is outstanding.
      return deadline(running, false);
    },
  };
}

export async function openHarborSave(): Promise<HarborSave> {
  try {
    return (isMiniTool || getMiniTool()) ? await deadline(openNative(), disabled) : openWeb();
  } catch { return disabled; }
}
