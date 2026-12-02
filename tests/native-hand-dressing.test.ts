import { expect, test, vi } from 'vitest';
import { CELL_H, key, SIZE_X } from '@/core/grid';
import { resolveDressing } from '@/resolve';
import oldTowns from '@/world/old-links.json';
import { createModel } from '../wechat/model';

vi.mock('../wechat/target', () => ({ isTapTap: true, savePrefix: 'littlecity.tap.' }));

test('a hand edit lands immediately; dressing, undo and redo deliver only the latest complete town', () => {
  const code = oldTowns.links.find(link => link.name === 'grown, generator 1, seed 4')!.code;
  const model = createModel({
    getStorageSync: key => key === 'littlecity.tap.active.v1' ? JSON.stringify({ code }) : '',
    getStorageInfoSync: () => ({ keys: [] }), setStorageSync() {}, removeStorageSync() {},
  });
  const first = model.poll()!;
  expect(first.sliced).toBe(false);
  const original = model.game.world;
  const poll = model.game.poll.bind(model.game);
  // Make each rules phase yield, as on a slow CPU.
  const calls = vi.spyOn(model.game, 'poll').mockImplementation(shouldYield => poll(shouldYield && (() => true)));
  const { terrain } = model.game;
  let placed = false;
  for (let i = 0; i < terrain.height.length && !placed; i++) {
    const h = terrain.height[i]!, x = i % SIZE_X, z = Math.floor(i / SIZE_X);
    if (!h || original.blocks.has(key(x, h, z))) continue;
    placed = model.applyPick({ hit: 'terrain', cell: key(x, h - 1, z), target: key(x, h, z),
      normal: [0, 1, 0], from: null, point: [x + 0.5, h * CELL_H, z + 0.5] });
  }
  expect(placed).toBe(true);
  const edited = model.game.world;
  expect(edited.blocks.size).toBe(original.blocks.size + 1);
  expect(model.poll()).toBeNull();
  expect(calls).not.toHaveBeenCalled();
  expect(model.poll()).toBeNull();
  expect(calls.mock.lastCall?.[0]).toBeTypeOf('function');
  expect(model.undo()).toBe(true);
  expect(model.game.world).toBe(original);
  expect(model.poll()).toBeNull();
  expect(model.poll()).toBeNull();
  expect(model.redo()).toBe(true);
  expect(model.game.world).toBe(edited);
  expect(model.poll()).toBeNull();
  let latest = model.poll();
  for (let i = 0; !latest && i < 1000; i++) latest = model.poll();
  expect(latest?.sliced).toBe(true);
  expect(latest?.shape).toBe(model.game.shape);
  const full = resolveDressing(model.game.shape);
  expect(latest?.dressing.hash).toBe(full.hash);
  expect(latest?.dressing.actors).toEqual(full.actors);
  expect(model.poll()).toBeNull();
  model.flush();
});
