import { afterEach, expect, test, vi } from 'vitest';
import { CELL_H, key, SIZE_X } from '@/core/grid';
import { createModel } from '../wechat/model';

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

function start() {
  vi.useFakeTimers();
  const model = createModel({
    getStorageSync: () => '', getStorageInfoSync: () => ({ keys: [] }),
    setStorageSync() {}, removeStorageSync() {},
  });
  return model;
}

test('a long cold shader compile leaves the first island available for the full welcome interval', () => {
  const model = start();
  model.tick(0, false);
  model.tick(10000, false);
  expect(model.busy).toBe(false);
  model.tick(10016, true);
  model.tick(10915, true);
  expect(model.busy).toBe(false);
  model.tick(10916, true);
  expect(model.busy).toBe(true);
});

test('manual construction in the first visible interval cancels the welcome town', () => {
  const model = start();
  model.tick(0, false);
  model.tick(10000, true);
  const { terrain, world } = model.game;
  let built = false;
  for (let i = 0; i < terrain.height.length && !built; i++) {
    const h = terrain.height[i]!, x = i % SIZE_X, z = Math.floor(i / SIZE_X);
    if (h === 0 || world.blocks.has(key(x, h, z))) continue;
    built = model.applyPick({ hit: 'terrain', cell: key(x, h - 1, z), target: key(x, h, z),
      normal: [0, 1, 0], from: null, point: [x + 0.5, h * CELL_H, z + 0.5] });
  }
  expect(built).toBe(true);
  const edited = model.game.world;
  model.tick(11500, true);
  expect(model.busy).toBe(false);
  expect(model.game.world).toBe(edited);
});
