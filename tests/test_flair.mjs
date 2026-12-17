import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const url = new URL('../index.html', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({offline:true, viewport:{width:1280, height:800}});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const themes = new Set();
    for (const name of ['hamsters', 'goobers', 'cursedcats', 'cats']) {
      await page.goto(url + '#' + name + (name === 'cats' ? '?q=mr+fresh' : ''));
      await page.locator('.brand[data-view="' + name + '"]').waitFor();
      themes.add(await page.locator('#library-button').evaluate(async el => {
        // A hash change can reuse the page while the previous color fades out.
        await Promise.all(el.getAnimations().map(animation => animation.finished));
        return getComputedStyle(el).color;
      }));
    }
    assert.equal(themes.size, 4, 'each collection has a distinct active color');
    const fold = page.locator('#fold-banner');
    const banner = page.locator('#pack-banner');
    const first = page.locator('.tile').first();
    const title = page.locator('.details').nth(1);
    const gridWidth = (await first.boundingBox()).width;
    await title.hover();
    assert.equal(await title.getAttribute('data-title'), await title.textContent());
    assert.ok(await title.evaluate(el => getComputedStyle(el, '::after').content.includes(el.textContent)));
    assert.equal((await first.boundingBox()).width, gridWidth);
    await fold.click();
    assert.ok(await banner.isHidden());
    assert.ok(await page.locator('.brand #fold-banner').isVisible());
    await fold.click();
    assert.ok(await page.locator('#add-preview').isVisible());
    assert.equal(await page.locator('#query').inputValue(), 'mr fresh');
    await page.locator('#how-to').click();
    const toggle = page.locator('#guide-sparkles');
    if (await page.evaluate(() => matchMedia('(any-hover:hover) and (any-pointer:fine)').matches)) {
      assert.equal(await toggle.getAttribute('aria-checked'), 'true');
      await page.keyboard.press('Escape');
      const box = await first.boundingBox();
      await page.mouse.move(box.x+32, box.y+32);
      await page.locator('.pointer-spark').first().waitFor();
      await page.locator('.pointer-spark').first().waitFor({state:'detached'});
      await page.locator('#how-to').click();
      await toggle.click();
      await page.reload();
      await page.locator('#how-to').click();
      assert.equal(await toggle.getAttribute('aria-checked'), 'false');
      await toggle.click();
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await toggle.waitFor({state:'hidden'});
    await page.keyboard.press('Escape');
    await first.hover();
    assert.equal(await page.locator('.pointer-spark').count(), 0);
    await page.setViewportSize({width:320,height:620});
    await fold.click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator('#switch').click();
    await page.locator('#collections [href="#hamsters"]').click();
    await page.locator('.brand[data-view="hamsters"]').waitFor();
    assert.ok(await fold.isHidden());
    assert.ok(await page.locator('.byline').isVisible());
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'collection themes, titles, collapsible preview and sparkle preferences passed');
  } finally {
    await browser.close();
  }
}
