// Real gallery, isolated browser and a deferred clipboard. Never write to
// the desktop clipboard or rely on a particular browser permission setting.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const url = new URL('../index.html', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const viewport = engine === webkit ? {width:390, height:844} : {width:1280, height:800};
    const page = await browser.newPage({offline:true, viewport, reducedMotion:'no-preference'});
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.ClipboardItem = class {
        constructor(data) { this.png = data['image/png']; }
      };
      Object.defineProperty(navigator, 'clipboard', {value:{
        async write([item]) {
          if ((await item.png).type !== 'image/png') throw Error('Expected a PNG');
          await new Promise((resolve, reject) => {
            window.finishWrite = ok => {
              window.finishWrite = null;
              if (ok) resolve();
              else reject(Error('Mock denial'));
            };
          });
        },
      }});
    });
    await page.goto(url + '#hamsters?q=heart+eyes');
    const tile = page.locator('#grid .well').first();
    const canvas = page.locator('#copy-confetti');
    await tile.waitFor();
    // Provide inline bytes as in the portable gallery. Direct file:// copies
    // otherwise enter the fallback without reaching the clipboard API.
    await page.evaluate(() => {
      const row = window.REACTIONS.find(row => row.id === 'heart-eyes');
      row.data = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGMUPPOfARtgwio6aCUAdlEB7L6ChI0AAAAASUVORK5CYII=';
    });
    const finish = async (ok, roll = .5) => {
      await page.waitForFunction(() => !!window.finishWrite);
      await page.evaluate(({ok, roll}) => {
        // Fix just the odds for this write. Leave the flight paths random.
        const random = Math.random;
        if (ok) Math.random = () => { Math.random = random; return roll; };
        window.finishWrite(ok);
      }, {ok, roll});
    };
    await tile.click();
    await finish(false);
    await page.locator('#fallback').waitFor();
    assert.equal(await canvas.count(), 0, 'A denied write must not celebrate');

    await page.locator('#copy').click();
    await page.waitForFunction(() => !!window.finishWrite);
    assert.equal(await canvas.count(), 0, 'A pending write must not celebrate');
    await finish(true);
    // Both corner cannons must actually paint into the same transparent layer.
    await page.waitForFunction(() => {
      const c = document.getElementById('copy-confetti');
      if (!c) return false;
      return [0, c.width - 130].every(x => {
        const pixels = c.getContext('2d').getImageData(x, c.height - 130, 130, 130).data;
        return pixels.some((value, i) => i % 4 === 3 && value > 128);
      });
    });
    assert.equal(await canvas.evaluate(c => getComputedStyle(c).pointerEvents), 'none');
    const width = await page.evaluate(() => document.body.clientWidth); // Excludes any scrollbar gutter.
    assert.deepEqual(await canvas.boundingBox(), {x:0, y:0, width, height:viewport.height});
    assert.equal(await canvas.evaluate(c => c.matches(':popover-open')), true);
    await page.locator('#close').click();
    await page.evaluate(() => {
      for (let i = 0; i < 10; i++) ReactionCelebration.fire();
    });
    assert.equal(await canvas.count(), 1, 'Rapid copies share one layer');
    await canvas.waitFor({state:'detached'});

    // A lucky, successful copy should paint the pink cheeks, golden confetti
    // and coral fireworks on the same layer, then clear it without a click.
    await tile.click();
    await finish(true, .999);
    await page.waitForFunction(() => {
      const c = document.getElementById('copy-confetti');
      if (!c) return false;
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let cheek = false, gold = false, flare = false;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 240) continue;
        const rgb = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
        if (rgb === 0xff96aa) cheek = true;
        if (rgb === 0xffd534) gold = true;
        if (rgb === 0xf8797f) flare = true;
        if (cheek && gold && flare) return true;
      }
      return false;
    }, null, {polling:75});
    await canvas.waitFor({state:'detached'});

    await page.emulateMedia({reducedMotion:'reduce'});
    await page.locator('#query').press('Enter');
    await finish(true);
    await page.locator('#toast').filter({hasText:'Copied'}).waitFor();
    assert.equal(await canvas.count(), 0, 'Reduced motion keeps the toast only');
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'passed copy confirmation, denial, confetti, hamster jackpot, cleanup and reduced motion');
  } finally {
    await browser.close();
  }
}
