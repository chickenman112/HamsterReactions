// Search the real gallery offline. Do not touch the system clipboard.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const url = new URL('../index.html#hamsters', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({offline:true, viewport:{width:1280, height:800}});
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.writes = 0;
      Object.defineProperty(navigator, 'clipboard', {value:{write:async () => { window.writes++; }}});
      // Guard against an unintended native write even if the fallback changes.
      window.ClipboardItem = class {};
    });
    await page.goto(url);
    const query = page.locator('#query'), panel = page.getByRole('listbox', {name:'Search suggestions'});
    const titles = page.locator('.suggest-previews span');
    await page.locator('#grid .tile').first().waitFor();
    await query.click();
    assert.ok(await panel.isVisible());
    assert.ok(await panel.getByRole('option', {name:/Search for/}).count());
    await query.fill('cry');
    const first = await page.locator('#grid .details span').first().textContent();
    assert.equal(await titles.first().textContent(), first);
    assert.ok(await panel.getByRole('option', {name:'Search for crying',exact:true}).isVisible());
    await query.press('ArrowDown');
    const selected = panel.locator('[aria-selected=true]');
    assert.equal(await selected.getAttribute('id'), await query.getAttribute('aria-activedescendant'));
    const term = await selected.textContent();
    await query.press('Enter');
    assert.equal(await query.inputValue(), term);
    assert.equal(await query.getAttribute('aria-expanded'), 'false');
    assert.ok(await page.locator('#detail').isHidden());
    await query.fill('sad');
    await query.press('Escape');
    assert.ok(await panel.isHidden());
    assert.equal(await query.inputValue(), 'sad');
    await query.press('ArrowDown');
    assert.ok(await page.locator('#grid .tile .well').first().evaluate(el => el === document.activeElement));
    await query.fill('happy');
    await query.press('ArrowUp');
    const preview = await selected.textContent();
    await query.press('Enter');
    assert.equal(await page.locator('#detail-title').textContent(), preview);
    assert.ok(await page.locator('#detail').isVisible());
    await page.locator('#close').click();
    await query.fill('cry');
    await query.dispatchEvent('compositionstart');
    assert.ok(await panel.isHidden());
    await query.dispatchEvent('compositionend');
    assert.ok(await panel.isVisible());
    await query.press('Tab');
    assert.ok(await panel.isHidden());
    await query.fill('zzzzzz-no-match');
    assert.ok(await panel.isHidden());
    assert.equal(await page.evaluate(() => window.writes), 0);
    await query.fill('');
    await page.locator('.category').filter({hasText:'Sad'}).click();
    await query.fill('cry');
    const current = await page.locator('#grid .details span').allTextContents();
    const previews = await titles.allTextContents();
    assert.ok(previews.length);
    assert.deepEqual(previews, current.slice(0, previews.length));
    await page.locator('.category').first().click();
    assert.ok(await panel.isHidden());
    // A normal Enter goes to the existing copy handler. This direct file open
    // lacks embedded data, so the original fallback should appear.
    await query.fill('cry');
    await query.press('Enter');
    await page.locator('#fallback:visible').waitFor();
    assert.ok(await panel.isHidden());
    assert.equal(await page.locator('#detail-title').textContent(), first);
    await page.close();

    const touch = await browser.newPage({offline:true, viewport:{width:320,height:670},
      isMobile:true, hasTouch:true, reducedMotion:'reduce'});
    touch.setDefaultTimeout(6000);
    touch.on('pageerror', error => errors.push(error.message));
    await touch.goto(url);
    await touch.locator('#grid .tile').first().waitFor();
    const mobile = touch.locator('#query');
    await mobile.fill('cry');
    const popup = touch.locator('#search-suggestions');
    const box = await popup.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 320);
    assert.equal(await popup.evaluate(el => el.getAnimations({subtree:true}).length), 0);
    await touch.getByRole('option', {name:'Search for crying', exact:true}).tap();
    assert.equal(await mobile.inputValue(), 'crying');
    assert.ok(await popup.isHidden());
    await mobile.tap();
    await touch.getByRole('button', {name:'Hide suggestions'}).tap();
    assert.ok(await popup.isHidden());
    await mobile.tap();
    const pick = touch.locator('.suggest-previews [role=option]').first();
    const title = await pick.textContent();
    await pick.tap();
    await touch.locator('#detail:visible').waitFor();
    assert.equal(await touch.locator('#detail-title').textContent(), title);
    assert.ok(await popup.isHidden());
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'passed scoped suggestions, keyboard, IME, copy fallback and touch previews');
  } finally {
    await browser.close();
  }
}
