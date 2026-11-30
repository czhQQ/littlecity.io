import { expect, test } from 'vitest';
import { launchBrowser, openPage } from '../../tools/lib/browser.mjs';
import { startServer } from '../../tools/lib/vite.mjs';

test('the harbor homepage opens the first voyage and its next sailing forecast', async () => {
  const server = await startServer({ legacySandbox: false });
  try {
    const browser = await launchBrowser();
    try {
      const { page, errors } = await openPage(browser, server.url + '/', { width: 390, height: 844 });
      expect(await page.title()).toBe('港口小镇');
      await page.locator('#voyage').click();
      expect(await page.locator('#sheet-title').textContent()).toBe('船期牌');
      await page.locator('[data-act="tab-2"]').click();
      expect(await page.locator('[data-act="tab-2"]').getAttribute('class')).toContain('active');
      expect(await page.locator('#town-view canvas').count()).toBe(1);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
