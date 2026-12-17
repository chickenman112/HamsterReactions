// Hold the actual catalog so that the wheel is tested during a pending load.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import { forEachBrowser } from './browsers.mjs';

const root = new URL('../', import.meta.url);
const url = 'https://mascot.test/index.html';
const portrait = 'transparent/happy/round-eyes.png';
await forEachBrowser(async ({ engine, newPage, errors }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    const page = await newPage({viewport:{width:1120,height:740}, reducedMotion:'no-preference'}, 10000);
    await page.route('**/*', async route => {
      const request = new URL(route.request().url());
      const file = request.pathname.slice(1);
      if (request.origin !== 'https://mascot.test' ||
          !/^(?:index\.html|catalog\.js|reaction-search\.js|visual-matches\.js|packs\/index\.js|web\/[\w-]+\.(?:js|css)|(?:transparent|scenes|originals)\/[\w/-]+\.png)$/.test(file)) {
        return route.abort();
      }
      if (file === 'catalog.js') await gate;
      return route.fulfill({path:fileURLToPath(new URL(file, root))});
    });
    await page.goto(url + '#hamsters?q=heart+eyes', {waitUntil:'commit'});
    const wheel = page.locator('#hamster-loader');
    await wheel.waitFor();
    assert.ok(await wheel.locator('.wheel-treads').evaluate(el => el.getAnimations().length));
    assert.equal(await wheel.locator('.wheel-runner image').getAttribute('href'), portrait);
    assert.equal(await page.locator('#grid .tile').count(), 0);
    release();
    await wheel.waitFor({state:'detached'});
    const face = page.locator('#mascot .hammy');
    await face.waitFor();
    assert.equal(await face.locator('image').getAttribute('href'), portrait);
    assert.equal(await face.locator('.hammy-eyes use').getAttribute('href'), '#hammy-art');
    assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),
      await page.locator('#mascot img').evaluate(el => el.src));
    assert.equal(await page.locator('#mascot img').getAttribute('src'), 'transparent/love/heart-eyes.png');
    await page.mouse.move(990, 400);
    await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.hammy-gaze')).transform).e > 0);
    await page.mouse.move(1, 40);
    await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.hammy-gaze')).transform).e < 0);
    await page.locator('html').dispatchEvent('pointerleave');
    assert.equal(await face.locator('.hammy-gaze').evaluate(el => el.style.transform), '');
    assert.ok(await face.locator('.hammy-eyes').evaluate(el => el.getAnimations().length));
    await page.locator('#clear').click();
    const category = name => page.locator('#categories .category').filter({hasText:name});
    const expressions = new Set();
    for (const label of ['Happy','Sad','Love','Mad','Tired','Shocked','Confused',
                         'Awkward','Silly','Replies','Life','Food','Costumes']) {
      await category(label).click();
      assert.equal(await face.getAttribute('data-mood'), label);
      const src = await face.locator('image').getAttribute('href');
      assert.ok(src.startsWith('transparent/' + label.toLowerCase() + '/'), src);
      if (label === 'Love') assert.equal(src, 'transparent/love/heart-eyes.png');
      expressions.add(src);
    }
    assert.equal(expressions.size, 13);
    await category('All').click();
    assert.equal(await face.locator('image').getAttribute('href'), portrait);
    await page.goto(url + '#goobers?q=happy');
    await page.locator('.brand[data-view="goobers"]').waitFor();
    assert.equal(await face.count(), 0);
    assert.ok(await page.locator('#mascot img').isVisible());
    await page.goto(url + '#hamsters?q=');
    await face.waitFor();
    const button = page.getByRole('button', {name:'Back to top'});
    assert.equal(await page.locator('#back-to-top image').getAttribute('href'), portrait);
    assert.ok(await button.isHidden());
    await page.evaluate(() => scrollTo(0, 3 * innerHeight));
    await button.click();
    await page.waitForFunction(() => scrollY === 0);
    await button.waitFor({state:'hidden'});

    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:320,height:650});
    assert.equal(await face.evaluate(el => el.getAnimations({subtree:true}).length), 0);
    await page.evaluate(() => scrollTo(0, 3 * innerHeight));
    await button.waitFor();
    const box = await button.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 320 && box.y + box.height <= 650);
    assert.equal(await button.evaluate(el => el.getAnimations({subtree:true}).length), 0);
    await button.press('Enter');
    await button.waitFor({state:'hidden'});
    assert.ok(await page.evaluate(() => !scrollY && document.activeElement.id === 'query'));
    // If the animated portrait cannot load, the collection's original logo stays visible.
    await face.locator('image').evaluate(el => el.setAttribute('href', 'missing.png'));
    await page.locator('#mascot img').waitFor({state:'visible'});
    assert.deepEqual(errors, []);
    console.log(engine, 'loading wheel, mascot expressions, collection avatars, rocket and reduced motion passed');
  } finally {
    release();
  }
});
