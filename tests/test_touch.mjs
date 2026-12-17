// Chromium receives real multitouch via CDP. WebKit exercises the same
// gesture state machine with pointer events in a mobile WebView.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const url = new URL('../index.html', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport:{width:390, height:844}, isMobile:true, hasTouch:true, offline:true,
    });
    page.setDefaultTimeout(8500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.copies = 0;
      window.ClipboardItem = class { constructor(data) { this.png = data['image/png']; } };
      Object.defineProperty(navigator, 'clipboard', {value:{write:async ([item]) => {
        if ((await item.png).type !== 'image/png') throw Error('Wrong clipboard format');
        window.copies++;
      }}});
    });
    const cdp = engine === chromium ? await page.context().newCDPSession(page) : null;
    async function gesture(target) {
      const box = await target.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const pointers = new Map();
      return async (type, id, dx = 0, dy = 0) => {
        const point = {id, x:x + dx, y:y + dy};
        if (type === 'up' || type === 'cancel') pointers.delete(id);
        else pointers.set(id, point);
        if (cdp) {
          const action = {down:'touchStart', move:'touchMove', up:'touchEnd', cancel:'touchCancel'};
          await cdp.send('Input.dispatchTouchEvent', {type:action[type], touchPoints:[...pointers.values()]});
        } else {
          await target.dispatchEvent('pointer' + type, {pointerId:id, pointerType:'touch',
            isPrimary:id === 1, clientX:point.x, clientY:point.y});
        }
      };
    }
    const menu = page.locator('#quick-actions'), well = page.locator('#grid .well').first();
    const image = page.locator('#large'), zoom = page.locator('.preview .zoom');
    const zoomLevel = () => image.evaluate(img => new DOMMatrix(getComputedStyle(img).transform).a);
    async function hold() {
      const send = await gesture(well);
      await send('down', 1);
      await menu.waitFor();
      await send('up', 1);
      // The press ends over the menu on short screens. No action should fire.
      if (!cdp) await well.dispatchEvent('click', {detail:1});
      assert.ok(await menu.isVisible());
    }

    await page.goto(url + '#hamsters?q=heart+eyes');
    await well.waitFor();
    await page.evaluate(() => {
      window.REACTIONS.find(row => row.id === 'heart-eyes').data =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGMUPPOfARtgwio6aCUAdlEB7L6ChI0AAAAASUVORK5CYII=';
    });
    const send = await gesture(well);
    await send('down', 1);
    await send('move', 1, 35, 10);
    await page.waitForTimeout(510);
    assert.ok(await menu.isHidden(), 'Scrolling must not open a menu');
    await send('cancel', 1);
    await hold();
    assert.equal(await page.evaluate(() => window.copies), 0);
    assert.equal(await menu.locator('h2').textContent(), 'Heart eyes');
    assert.ok(await menu.locator('.quick-still').isHidden());
    await menu.locator('.quick-copy').tap();
    await page.waitForFunction(() => window.copies === 1);
    await hold();
    await menu.locator('.quick-star').tap();
    assert.equal(await page.locator('.tile .star').first().getAttribute('aria-pressed'), 'true');
    await hold();
    assert.match(await menu.locator('.quick-star').textContent(), /Remove/);
    await menu.locator('.quick-preview').tap();
    await image.waitFor();
    await page.locator('#detail').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const title = await page.textContent('#detail-title');
    assert.equal(title, 'Heart eyes');
    const pinch = await gesture(image);
    await pinch('down', 1, -32);
    await pinch('down', 2, 32);
    await pinch('move', 1, -88);
    await pinch('move', 2, 88);
    await pinch('up', 2, 88);
    await pinch('up', 1, -88);
    assert.ok(await zoomLevel() > 2, 'Two-finger spread zooms the actual image');
    assert.equal(await page.evaluate(() => window.visualViewport.scale), 1);
    const pan = await gesture(image);
    await pan('down', 1);
    await pan('move', 1, -70, 32);
    await pan('up', 1, -70, 32);
    assert.ok(await image.evaluate(img => new DOMMatrix(getComputedStyle(img).transform).e < -20));
    assert.equal(await page.textContent('#detail-title'), title, 'A pan should not navigate');
    await zoom.tap();
    assert.equal(await zoomLevel(), 1);
    await zoom.tap();
    assert.equal(await zoomLevel(), 2);
    await page.tap('.preview [data-version="original"]');
    assert.equal(await zoomLevel(), 1);
    await page.emulateMedia({reducedMotion:'reduce'});
    await zoom.tap();
    await page.tap('#next');
    assert.notEqual(await page.textContent('#detail-title'), title);
    assert.equal(await zoomLevel(), 1);
    await page.tap('#close');
    assert.equal(await page.evaluate(() => window.copies), 1);
    await page.goto(url + '#cursedcats?q=maxwell');
    await page.locator('.brand[data-view="cursedcats"]').waitFor();
    await hold();
    assert.equal(await menu.locator('.quick-copy').textContent(), 'Copy GIF');
    assert.ok(await menu.locator('.quick-still').isVisible());
    assert.equal(await menu.evaluate(el => el.getAnimations().length), 0);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
    assert.equal(await page.inputValue('#query'), 'maxwell');
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'long press, cancellation, single copy, favorites, pinch, pan and reset passed');
  } finally {
    await browser.close();
  }
}
