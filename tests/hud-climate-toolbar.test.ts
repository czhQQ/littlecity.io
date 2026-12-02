import { expect, test, vi } from 'vitest';
import { createHud } from '../wechat/hud';

vi.mock('../wechat/target', () => ({ isTapTap: true }));

test('the compact climate controls remain usable before their atlas loads and respect the safe area', () => {
  const text: { label: string; x: number; y: number }[] = [];
  const context = new Proxy({
    measureText(label: string) { return { width: label.length * 9 }; },
    fillText(label: string, x: number, y: number) { text.push({ label, x, y }); },
  }, { get: (target, key, receiver) => Reflect.get(target, key, receiver) ?? (() => {}) });
  const canvas = { width: 320, height: 568, getContext: () => context as unknown as CanvasRenderingContext2D };
  const safe = { left: 19, top: 30, right: 305, bottom: 548 };
  const capsule = { left: 222, top: 32, right: 300, bottom: 67 };
  const hud = createHud(canvas, { width: 320, height: 568, pixelRatio: 1, safeArea: safe, capsule }, () => {});
  hud.draw();
  const controls = [['◷', '时间'], ['❀', '季节'], ['☁', '天气']] as const;
  const icons = controls.map(([glyph]) => text.find(mark => mark.label === glyph)!);
  expect(icons.map(icon => icon.x)).toEqual([49, 94, 139]);
  expect(icons.every(icon => icon.y - 22 > capsule.bottom)).toBe(true);
  expect(hud.contains(safe.left + 7, icons[0]!.y)).toBe(false);
  expect(hud.contains(190, icons[0]!.y)).toBe(false);
  for (const [i, [, label]] of controls.entries()) {
    const { x, y } = icons[i]!;
    expect(hud.touchStart(x, y)).toBe(true);
    hud.touchEnd(x, y);
    text.length = 0;
    hud.draw();
    expect(text.some(mark => mark.label === label)).toBe(true);
    hud.touchStart(x, y);
    hud.touchEnd(x, y);
    expect(hud.panelOpen).toBe(false);
    text.length = 0;
    hud.draw();
    expect(text.some(mark => mark.label === label)).toBe(false);
  }
});
