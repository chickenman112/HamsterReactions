// Check actual frames and hit testing in an isolated public gallery.
import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';

const url = new URL('../index.html#hamsters?q=happy', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const phone = engine === webkit;
    const page = await browser.newPage({
      viewport:phone ? {width:390,height:844} : {width:1280,height:800},
      offline:true, isMobile:phone, hasTouch:phone, reducedMotion:'no-preference',
    });
    const errors = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    // WebKit updates existing MediaQueryLists on a later rendering step.
    await page.addInitScript(() => { window.motionPreference = matchMedia('(prefers-reduced-motion: reduce)'); });
    await page.goto(url);
    const first = page.locator('#grid .tile').first();
    await first.locator('.well img').evaluate(img => img.decode());

    // The miniature travels toward the header without moving the underlying card.
    const flight = await first.evaluate(el => {
      el.querySelector('.star').click();
      const layer = document.querySelector('.favorite-flight');
      const token = layer.querySelector('canvas');
      const target = document.querySelector('#saved svg').getBoundingClientRect();
      const animation = layer.getAnimations({subtree:true})[0];
      animation.pause();
      function distance(t) {
        animation.currentTime = animation.effect.getTiming().duration * t;
        const frame = token.getBoundingClientRect();
        return Math.hypot(frame.x - target.x, frame.y - target.y);
      }
      const start = distance(0), end = distance(.95);
      animation.finish();
      return {start, end, pointer:getComputedStyle(layer).pointerEvents};
    });
    assert.ok(flight.end < flight.start / 3);
    assert.equal(flight.pointer, 'none');
    await page.locator('.favorite-flight').waitFor({state:'detached'});
    assert.equal(await first.locator('.star').getAttribute('aria-pressed'), 'true');
    await page.locator('#grid .details').nth(1).click();
    await page.locator('#large').evaluate(img => img.decode());
    await page.locator('#detail-star').click();
    assert.ok(await page.locator('.favorite-flight').evaluate(el => el.matches(':popover-open')));
    await page.locator('#close').click();
    await page.locator('.favorite-flight').waitFor({state:'detached'});

    // Keep drag payloads available to other apps even when painting a custom ghost.
    if (!phone) {
      const drag = await first.locator('img').evaluate(img => {
        const transfer = new DataTransfer();
        let ghost;
        transfer.setDragImage = canvas => { ghost = canvas.width; };
        const fire = type => img.dispatchEvent(new DragEvent(type, {bubbles:true, cancelable:true, dataTransfer:transfer}));
        const accepted = fire('dragstart');
        const tilted = img.closest('.well').classList.contains('dragging-reaction');
        fire('dragend');
        return {accepted, tilted, ghost, data:transfer.getData('DownloadURL')};
      });
      assert.ok(drag.accepted && drag.tilted && drag.ghost > 0);
      assert.match(drag.data, /^image\/png:/);
      assert.equal(await page.locator('.dragging-reaction').count(), 0);
      const well = first.locator('.well');
      await well.hover();
      await page.mouse.down();
      await page.waitForFunction(() => document.querySelector('#grid .well').getBoundingClientRect().width <
        document.querySelector('#grid .tile').clientWidth * .98);
      // Release without invoking copy or touching the OS clipboard.
      await page.mouse.move(1, 1, {steps:4});
      await page.keyboard.press('Escape');
      await page.mouse.up();
    }
    const type = value => page.evaluate(async value => {
      const input = document.querySelector('#query');
      input.value = value;
      input.dispatchEvent(new Event('input', {bubbles:true}));
      const cards = document.querySelector('#grid').getAnimations({subtree:true})
        .filter(a => a.effect.target.matches('.tile'));
      await Promise.all(cards.map(a => a.finished));
      return cards.length;
    }, value);
    const changed = await type('cry');
    assert.ok(changed > 0 && changed <= 48);
    assert.equal(await type('CRY '), 0, 'Equivalent searches should stay in place');
    const switchPack = key => page.evaluate(key => new Promise(resolve => {
      window.addEventListener('hashchange', () => {
        resolve({
          outgoing:document.querySelectorAll('.departing-cards canvas').length,
          incoming:document.querySelector('#grid').classList.contains('dealing'),
          overflow:document.documentElement.scrollWidth > innerWidth,
        });
      }, {once:true});
      location.hash = key;
    }), key);
    await first.locator('img').evaluate(img => img.decode());
    const deck = await switchPack('goobers');
    assert.ok(deck.incoming && deck.outgoing > 0 && deck.outgoing <= 48 && !deck.overflow);
    await page.locator('.departing-cards').waitFor({state:'detached'});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(() => window.motionPreference.matches);
    assert.equal(await type('smile'), 0);
    assert.deepEqual(await switchPack('hamsters'), {outgoing:0, incoming:false, overflow:false});
    await first.locator('img').evaluate(img => img.decode());
    await first.locator('.star').click();
    assert.equal(await page.locator('.favorite-flight').count(), 0);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'favorites, card motion, search and collection transitions, reduced motion passed');
  } finally {
    await browser.close();
  }
}
