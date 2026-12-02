import { expect, test } from 'vitest';
import { createHud } from '../wechat/hud';
import { GAME_TITLE } from '../wechat/game-title';

test('disabled controls and climate stops leave later HUD paint opaque on native canvases', () => {
  const text: { label: string; alpha: number }[] = [];
  // This bridge keeps the paint alpha across restore(), independently of the canvas transform stack.
  const context = new Proxy({
    globalAlpha: 1,
    measureText(label: string) { return { width: label.length * 9 }; },
    fillText(label: string) { text.push({ label, alpha: this.globalAlpha }); },
  }, { get: (target, key, receiver) => Reflect.get(target, key, receiver) ?? (() => {}) });
  const canvas = { width: 390, height: 760, getContext: () => context as unknown as CanvasRenderingContext2D };
  const hud = createHud(canvas, { width: 390, height: 760, pixelRatio: 1 }, () => {});
  hud.setState({ showPrivacy: true, canUndo: true, canRedo: false });
  hud.draw();
  expect(text).toContainEqual({ label: '↷', alpha: 0.38 });
  expect(text).toContainEqual({ label: '隐私政策', alpha: 1 });
  expect(context.globalAlpha).toBe(1);

  hud.touchStart(40, 74);
  hud.touchEnd(40, 74);
  hud.draw();
  expect(text.some(entry => entry.alpha === 0.66)).toBe(true);
  expect(context.globalAlpha).toBe(1);
  hud.close();
  text.length = 0;
  hud.draw();
  expect(text).toContainEqual({ label: GAME_TITLE, alpha: 1 });
});
