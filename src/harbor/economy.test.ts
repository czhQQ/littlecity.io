import { expect, it } from 'vitest';
import { applyAction, freeStock, newGame, ordersFor, replay, retailCapacity, supplyFor, type HarborAction, type HarborState, type OrderId } from './economy';

function act(s: HarborState, ...commands: HarborAction[]): HarborState {
  return commands.reduce(applyAction, s);
}

function ship(s: HarborState, id: OrderId): HarborState {
  const order = ordersFor(s.voyage).find((o) => o.id === id)!;
  s = applyAction(s, { type: 'select', order: id });
  for (const good of ['bread', 'apple'] as const) if (order[good]) s = applyAction(s, { type: 'reserve', good, delta: order[good] });
  return applyAction(s, { type: 'ship' });
}

it('settles the four-voyage bridge and stall route with an intact 16 → 31 → 54 → 89 cash trail', () => {
  let s = act(ship(newGame(), 'starter'), { type: 'sell', good: 'bread', quantity: 1 }, { type: 'close' });
  expect(s.cash).toBe(16);
  expect(applyAction(s, { type: 'close' })).toBe(s);
  s = act(s, { type: 'build', upgrade: 'bridge' }, { type: 'next' });
  expect(s.stock).toEqual({ bread: 2, apple: 6 });
  expect(s.inTransit).toBe(2);
  expect(applyAction(s, { type: 'next' })).toBe(s);
  s = applyAction(s, { type: 'receive' });
  expect(applyAction(s, { type: 'receive' })).toBe(s);
  s = act(ship(s, 'bread'), { type: 'sell', good: 'bread', quantity: 1 }, { type: 'sell', good: 'apple', quantity: 1 }, { type: 'close' });
  expect(s.cash).toBe(31);
  expect(s.stock.apple).toBe(4);
  s = act(s, { type: 'hold', good: 'apple', delta: 1 }, { type: 'build', upgrade: 'stall' });
  expect(retailCapacity(s)).toBe(2);
  expect(retailCapacity(s, 3)).toBe(4);
  s = act(s, { type: 'next' }, { type: 'receive' });
  expect(freeStock(s)).toEqual({ bread: 4, apple: 4 });
  s = act(ship(s, 'bread'), { type: 'sell', good: 'bread', quantity: 1 }, { type: 'sell', good: 'apple', quantity: 3 }, { type: 'close' });
  expect(s.cash).toBe(54);
  s = act(s, { type: 'next' }, { type: 'receive' });
  s = act(ship(s, 'bread'), { type: 'sell', good: 'bread', quantity: 1 }, { type: 'sell', good: 'apple', quantity: 3 }, { type: 'close' });
  expect(s).toMatchObject({ phase: 'finished', cash: 89, stock: { bread: 0, apple: 2 }, best: { 0: 89 } });
  expect(s.history.map((r) => [r.voyage,r.shipIncome,r.retailIncome,r.cash])).toEqual([[1,12,4,16],[2,22,7,31],[3,22,13,54],[4,22,13,89]]);
  expect(applyAction(s, { type: 'next' })).toBe(s);
  const fresh = replay(s, 2);
  expect(fresh).toMatchObject({ cash: 0, stock: { bread: 3, apple: 0 }, bridge: false, stall: false, best: { 0: 89 } });
  expect(supplyFor(fresh, 3).apple).toBe(2);
  expect(supplyFor(replay(s, 6), 3).apple).toBe(6);
});

it('locks and releases stock independently for shipment and carryover, and refuses duplicate, partial and over-cap sales', () => {
  let s = act(newGame(), { type: 'hold', good: 'bread', delta: 1 }, { type: 'reserve', good: 'bread', delta: 1 });
  expect(applyAction(s, { type: 'ship' })).toBe(s);
  expect(applyAction(s, { type: 'sell', good: 'bread', quantity: 2 })).toBe(s);
  s = act(s, { type: 'reserve', good: 'bread', delta: -1 }, { type: 'select', order: null }, { type: 'hold', good: 'bread', delta: -1 });
  expect(freeStock(s).bread).toBe(3);
  s = ship(s, 'starter');
  expect(s.cash).toBe(12);
  expect(applyAction(s, { type: 'ship' })).toBe(s);
  expect(applyAction(s, { type: 'select', order: 'starter' })).toBe(s);
  s = act(s, { type: 'sell', good: 'bread', quantity: 1 }, { type: 'close' }, { type: 'build', upgrade: 'bridge' });
  expect(applyAction(s, { type: 'build', upgrade: 'bridge' })).toBe(s);
  s = act(s, { type: 'next' }, { type: 'sell', good: 'apple', quantity: 2 });
  expect(applyAction(s, { type: 'sell', good: 'apple', quantity: 1 })).toBe(s);
  s = act(s, { type: 'select', order: 'fruit' }, { type: 'reserve', good: 'apple', delta: 3 }, { type: 'select', order: 'bread' });
  expect(s.reserved.apple).toBe(0);
  s = act(s, { type: 'close' });
  expect(s.history[1].missedBread).toBe(2);
  expect(applyAction(s, { type: 'receive' })).toBe(s);
  const next = applyAction(s, { type: 'next' });
  expect(next.stock).toEqual({ bread: 4, apple: 4 });
});
