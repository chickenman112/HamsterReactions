// The public checkout exercises long tag lists, GIFs and real gallery navigation.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const url = new URL('../index.html', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport:{width:375, height:667}, isMobile:true, hasTouch:true, offline:true,
    });
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const cdp = engine === chromium ? await page.context().newCDPSession(page) : null;
    const sheet = page.locator('#detail');
    const title = () => page.textContent('#detail-title');
    const open = async hash => {
      await page.goto('about:blank');
      await page.goto(url + hash);
      await page.locator('#grid .details').first().tap();
      await sheet.waitFor();
      await sheet.evaluate(el => {
        const animations = el.getAnimations();
        if (matchMedia('(prefers-reduced-motion:reduce)').matches && animations.length) {
          throw Error('Reduced-motion sheet animated');
        }
        return Promise.all(animations.map(a => a.finished));
      });
    };
    async function checkLayout() {
      const pins = () => sheet.evaluate(el => {
        const box = s => el.querySelector(s).getBoundingClientRect();
        return [box('#close').top, box('#copy').bottom];
      });
      assert.equal(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollTop === 0), true);
      const [top, bottom] = await pins();
      const art = await page.locator('#large').boundingBox();
      assert.ok(art.y > top && art.y + art.height < bottom);
      assert.ok(top >= 0 && bottom <= page.viewportSize().height);
      await sheet.evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert.ok(await sheet.evaluate(el => el.scrollTop > 0));
      const [afterTop, afterBottom] = await pins();
      assert.ok(Math.abs(afterTop - top) < 1 && Math.abs(afterBottom - bottom) < 1);
      await sheet.evaluate(el => { el.scrollTop = 0; });
    }
    async function drag(selector, dx, dy) {
      const target = page.locator(selector);
      const rect = await target.boundingBox();
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      if (cdp) {
        // Real touch input catches touch-action conflicts and browser scroll cancellation.
        const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints});
        await send('touchStart', [{x, y}]);
        await send('touchMove', [{x:x + dx, y:y + dy}]);
        await send('touchEnd', []);
      } else {
        const point = {pointerId:21, pointerType:'touch', isPrimary:true};
        await target.dispatchEvent('pointerdown', {...point, clientX:x, clientY:y});
        await target.dispatchEvent('pointermove', {...point, clientX:x + dx, clientY:y + dy});
        await target.dispatchEvent('pointerup', {...point, clientX:x + dx, clientY:y + dy});
      }
    }
    await open('#all?q=crying+thumbs+up');
    await checkLayout();
    await drag('.sheet-head', 0, 112);
    await sheet.waitFor({state:'hidden'});

    await open('#hamsters?q=heart+eyes');
    const results = await page.locator('#grid .details span').allTextContents();
    assert.ok(results.length > 2);
    await drag('#large', -105, 9);
    assert.equal(await title(), results[1]);
    await drag('#large', 10, 15);
    assert.equal(await title(), results[1]);
    await drag('#large', 105, 2);
    assert.equal(await title(), results[0]);
    await page.tap('#close');

    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:320, height:580});
    await open('#cursedcats?q=maxwell');
    assert.ok(await page.isVisible('#copy-still'));
    // File mode has no share target. Test the extra button's layout without sharing.
    await page.locator('#share').evaluate(el => { el.hidden = false; });
    await checkLayout();
    await page.setViewportSize({width:844, height:390});
    await checkLayout();
    await page.setViewportSize({width:1200, height:850});
    await page.waitForFunction(() => !document.querySelector('#detail').classList.contains('bottom-sheet'));
    assert.equal(await page.locator('.dialog-content').evaluate(el => getComputedStyle(el).display), 'grid');
    await page.tap('#close');
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'mobile preview, touch gestures, pinned controls and desktop restoration passed');
  } finally {
    await browser.close();
  }
}
