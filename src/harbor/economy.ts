export type Goods = 'bread' | 'apple';
export type Stock = Record<Goods, number>;
export type Upgrade = 'bridge' | 'stall';
export type OrderId = 'starter' | 'bread' | 'fruit';
export type ThirdHarvest = 0 | 2 | 6;
export interface Order extends Stock {
  id: OrderId;
  label: string;
  pay: number;
}
export interface Receipt {
  voyage: number;
  order: OrderId | null;
  shipIncome: number;
  retailIncome: number;
  retail: Stock;
  missedBread: number;
  cash: number;
  stock: Stock;
}
export interface HarborState {
  version: 1;
  voyage: number;
  phase: 'trading' | 'between' | 'finished';
  cash: number;
  stock: Stock;
  inTransit: number;
  held: Stock;
  reserved: Stock;
  selected: OrderId | null;
  shipped: OrderId | null;
  bridge: boolean;
  stall: boolean;
  bridgeFrom: number | null;
  stallFrom: number | null;
  thirdApples: ThirdHarvest;
  best: Partial<Record<ThirdHarvest, number>>;
  retail: Stock;
  history: Receipt[];
}
export type HarborAction =
  | { type: 'select'; order: OrderId | null }
  | { type: 'reserve' | 'hold'; good: Goods; delta: number }
  | { type: 'sell'; good: Goods; quantity: number }
  | { type: 'ship' | 'close' | 'next' | 'receive' }
  | { type: 'build'; upgrade: Upgrade };

export const PRICE = { bread: 4, apple: 3 } as const;
export const BUILD_COST = { bridge: 14, stall: 12 } as const;
const opening: Order[] = [{ id: 'starter', label: '开港单', bread: 2, apple: 0, pay: 12 }];
const regular: Order[] = [
  { id: 'bread', label: '口粮单', bread: 3, apple: 1, pay: 22 },
  { id: 'fruit', label: '鲜果单', bread: 1, apple: 3, pay: 18 },
];
const empty = (): Stock => ({ bread: 0, apple: 0 });
export const ordersFor = (voyage: number): readonly Order[] => voyage === 1 ? opening : voyage >= 2 && voyage <= 4 ? regular : [];
export const freeStock = (s: HarborState): Stock => ({
  bread: s.stock.bread - s.held.bread - s.reserved.bread,
  apple: s.stock.apple - s.held.apple - s.reserved.apple,
});
export const retailCapacity = (s: HarborState, voyage = s.voyage): number => s.stallFrom !== null && voyage >= s.stallFrom ? 4 : 2;
export function supplyFor(s: HarborState, voyage: number): Stock {
  if (voyage === 1) return { bread: 3, apple: 0 };
  if (voyage < 2 || voyage > 4) return empty();
  return { bread: s.bridgeFrom !== null && voyage >= s.bridgeFrom ? 4 : 2, apple: voyage === 3 ? s.thirdApples : 6 };
}

export function newGame(thirdApples: ThirdHarvest = 0): HarborState {
  return {
    version: 1, voyage: 1, phase: 'trading', cash: 0, stock: { bread: 3, apple: 0 },
    selected: 'starter', shipped: null, held: empty(), reserved: empty(), retail: empty(),
    bridge: false, stall: false, bridgeFrom: null, stallFrom: null, thirdApples, history: [], inTransit: 0, best: {},
  };
}

export function replay(s: HarborState, thirdApples: ThirdHarvest): HarborState {
  return { ...newGame(thirdApples), best: { ...s.best } };
}

/** Failing a command is a no-op. Inventory includes both kinds of tagged baskets until a sale or shipment commits. */
export function applyAction(s: HarborState, action: HarborAction): HarborState {
  switch (action.type) {
    case 'receive':
      if (s.phase !== 'trading' || s.inTransit === 0) return s;
      return { ...s, inTransit: 0, stock: { ...s.stock, bread: s.stock.bread + s.inTransit } };
    case 'select': {
      if (s.phase !== 'trading' || s.shipped || s.selected === action.order) return s;
      if (action.order !== null && !ordersFor(s.voyage).some((o) => o.id === action.order)) return s;
      return { ...s, selected: action.order, reserved: empty() };
    }
    case 'hold':
    case 'reserve': {
      const { good, delta } = action;
      if (!Number.isSafeInteger(delta) || delta === 0) return s;
      const key = action.type === 'hold' ? 'held' : 'reserved';
      const n = s[key][good] + delta;
      if (n < 0 || delta > freeStock(s)[good]) return s;
      if (key === 'reserved') {
        const order = ordersFor(s.voyage).find((o) => o.id === s.selected);
        if (s.phase !== 'trading' || s.shipped || !order || n > order[good]) return s;
      } else if (s.phase === 'finished' || s.voyage === 4) return s;
      return { ...s, [key]: { ...s[key], [good]: n } };
    }
    case 'sell': {
      const { good, quantity } = action;
      const room = retailCapacity(s) - s.retail.bread - s.retail.apple;
      if (s.phase !== 'trading' || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > room || quantity > freeStock(s)[good]) return s;
      return {
        ...s, stock: { ...s.stock, [good]: s.stock[good] - quantity },
        retail: { ...s.retail, [good]: s.retail[good] + quantity }, cash: s.cash + quantity * PRICE[good],
      };
    }
    case 'ship': {
      const order = ordersFor(s.voyage).find((o) => o.id === s.selected);
      if (s.phase !== 'trading' || s.shipped || !order || s.reserved.bread !== order.bread || s.reserved.apple !== order.apple) return s;
      return {
        ...s, stock: { bread: s.stock.bread - order.bread, apple: s.stock.apple - order.apple },
        cash: s.cash + order.pay, reserved: empty(), selected: null, shipped: order.id,
      };
    }
    case 'close': {
      if (s.phase !== 'trading') return s;
      const receipt: Receipt = {
        voyage: s.voyage, order: s.shipped, shipIncome: ordersFor(s.voyage).find((o) => o.id === s.shipped)?.pay ?? 0,
        retailIncome: s.retail.bread * PRICE.bread + s.retail.apple * PRICE.apple, retail: s.retail, cash: s.cash, stock: s.stock, missedBread: s.inTransit,
      };
      const finished = s.voyage === 4;
      const best = finished ? { ...s.best, [s.thirdApples]: Math.max(s.best[s.thirdApples] ?? 0, s.cash) } : s.best;
      return { ...s, phase: finished ? 'finished' : 'between', selected: null, reserved: empty(), history: [...s.history, receipt], inTransit: 0, best };
    }
    case 'build': {
      const { upgrade } = action;
      if (s.phase !== 'between' || s[upgrade] || s.cash < BUILD_COST[upgrade]) return s;
      return { ...s, [upgrade]: true, [upgrade === 'bridge' ? 'bridgeFrom' : 'stallFrom']: s.voyage + 1, cash: s.cash - BUILD_COST[upgrade] };
    }
    case 'next': {
      if (s.phase !== 'between') return s;
      const voyage = s.voyage + 1;
      const supply = supplyFor(s, voyage);
      const inTransit = supply.bread - 2;
      return {
        ...s, voyage, phase: 'trading', inTransit, stock: { bread: s.stock.bread + 2, apple: s.stock.apple + supply.apple },
        held: empty(), reserved: empty(), selected: null, shipped: null, retail: empty(),
      };
    }
  }
}
