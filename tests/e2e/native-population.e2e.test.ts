import { chromium } from 'playwright';
import { expect, inject, test } from 'vitest';
import type { createHud as createNativeHud, HudState, HudViewport } from '../../wechat/hud';
import type { Rect } from '../../wechat/hud-paint';
import type {} from '../helpers/e2e-server';

test('resident patches match full Canvas2D pixels, hit targets and transparency during growth and play', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] });
  try {
    const page = await browser.newPage();
    const url = inject('lcServerUrl');
    await page.route('**/hud-pixels', route => route.fulfill({ contentType: 'text/html', body: '<meta charset="utf-8">' }));
    await page.route('**/hud-icons.png', route => route.continue({ url: url + '/wechat/hud-icons.png' }));
    await page.goto(url + '/hud-pixels');
    await page.addScriptTag({ type: 'module', content: "import {createHud} from '/wechat/hud.ts'; window.createHud = createHud;" });
    await page.waitForFunction('window.createHud');
    const results = await page.evaluate(async () => {
      Date.now = () => 1000;
      const { createHud } = window as unknown as { createHud: typeof createNativeHud };
      const results = [];
      const screens: HudViewport[] = [
        { width: 390, height: 844, pixelRatio: 3 },
        { width: 288, height: 380, pixelRatio: 2.75, backingWidth: 790, backingHeight: 1039,
          safeArea: { top: 15, bottom: 367, left: 7, right: 281 },
          capsule: { top: 18, bottom: 53, left: 157, right: 274 } },
      ];
      for (const view of screens) for (const busy of [false, '小镇正在生长…']) {
        const canvas = document.createElement('canvas'), reference = document.createElement('canvas');
        const actions: string[] = [];
        const icons = new Image(), referenceIcons = new Image();
        const hud = createHud(canvas, view, action => actions.push(action), undefined, icons);
        const full = createHud(reference, view, () => {}, undefined, referenceIcons);
        await Promise.all([icons.decode(), referenceIcons.decode()]);
        const update = (state: Partial<HudState>) => { hud.setState(state); full.setState(state); };
        const check = () => {
          const update = hud.draw();
          // Make the reference take the ordinary full repaint without changing its final content.
          full.setState({ sound: false }); full.setState({ sound: true }); full.draw();
          const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
          const a = pixels(canvas), b = pixels(reference);
          for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) {
            throw new Error(JSON.stringify({ width: canvas.width, busy, update, x: (i >> 2) % canvas.width,
              y: Math.floor((i >> 2) / canvas.width), channel: i % 4, value: a[i], expected: b[i] }));
          }
          return update;
        };
        const patches: boolean[] = [];
        const isPatch = (value: ReturnType<typeof check>): value is Rect => typeof value === 'object' && 'x' in value;
        update({ population: 3, busy, canSkip: !!busy, showPrivacy: true }); check();
        update({ population: 8, mood: 4, townEvent: '晴天' });
        const patch = check();
        if (!isPatch(patch)) throw new Error('Resident value did not use a patch');
        const coverage = patch.w * patch.h / (canvas.width * canvas.height);
        const x = (patch.x + patch.w / 2) * view.width / canvas.width;
        const y = (patch.y + patch.h / 2) * view.height / canvas.height;
        const centre = canvas.getContext('2d')!.getImageData(2, Math.floor(canvas.height / 2), 1, 1).data[3]!;
        hud.touchStart(x, y); hud.touchEnd(x, y);
        const hit = busy ? actions.includes('skipGrowth') : hud.panelOpen;
        hud.close(); full.close(); check();
        for (const state of [{ population: 10 }, { population: 0 }, { population: 4 },
          { population: 7, townName: '临海小镇' }]) {
          update(state); patches.push(isPatch(check()));
        }
        hud.open('menu'); full.open('menu'); check();
        update({ population: 6 }); patches.push(isPatch(check()));
        hud.close(); full.close(); check();
        hud.resize(view); full.resize(view);
        update({ population: 5 }); patches.push(isPatch(check()));
        results.push({ coverage, busy: !!busy, centre, patches, hit });
      }
      return results;
    });
    expect(results).toHaveLength(4);
    for (const result of results) {
      expect(result.coverage).toBeLessThan(0.04);
      expect(result.centre > 0).toBe(result.busy);
      expect(result.patches).toEqual([false, false, false, false, false, false]);
      expect(result.hit).toBe(true);
    }
  } finally {
    await browser.close();
  }
});
